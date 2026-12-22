// Step 2 of bin/image-test: the tools of the server against a real Mealie.
//
// 1. tools/list equals tools.json.
// 2. Each tool runs, with create, read, update and delete in each group, as a
//    user that is not an admin: once with the organize permission only, and
//    once with manage and organize, the permissions of the design.
// 3. The permissions that each kind of item needs.
// 4. The recipe of another user of the household: update works, delete does not.
// 5. A recipe and a cookbook set public through the tools get 404 on the
//    explore routes without a login, with a private group and household.
// 6. The same user, made an admin as in the design, deletes the recipe of
//    another user of the household.
//
// A failed check does not stop the run: the end lists each one.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mcpClient } from "./mcp.mjs";
import { login, loginAsAdmin, waitFor } from "./mealie.mjs";
import { png } from "./png.mjs";

const TOOLS = JSON.parse(readFileSync(new URL("../tools.json", import.meta.url), "utf8"));
const FIXTURE = "http://fixture:8080";
const mealieUrl = process.env.MEALIE_URL;
const mcpUrl = process.env.MCP_URL;
const mcp = mcpClient(mcpUrl);
const today = new Date().toISOString().slice(0, 10);

const failures = [];
let called = new Set();

async function check(title, run) {
  try {
    await run();
    console.log(`ok   ${title}`);
  } catch (err) {
    failures.push(`${title}: ${err.message}`);
    console.log(`FAIL ${title}: ${err.message}`);
  }
}

// Call a tool that must work.
async function tool(name, args) {
  const { error, value } = await mcp.call(name, args);
  if (error !== undefined) throw new Error(`${name} answered: ${error}`);
  called.add(name);
  return value;
}

// Call a tool that Mealie may refuse: true when it worked, false on a 403.
async function allowed(name, args) {
  const { error } = await mcp.call(name, args);
  if (error === undefined) return true;
  if (/^Forbidden|may not do this/.test(error)) return false;
  throw new Error(`${name} answered: ${error}`);
}

const byId = (items, id) => items.find((item) => item.id === id);

// ---------------------------------------------------------------- the server

await waitFor("the server", async () => assert.ok((await fetch(`${mcpUrl}/health`)).ok), 30);
const admin = await loginAsAdmin(mealieUrl);
const adminUser = await admin("GET", "/users/self");

await check("tools/list equals the names of tools.json", async () => {
  await mcp.initialize();
  assert.deepEqual((await mcp.listTools()).sort(), TOOLS);
});

const user = await tool("get_current_user");
await check("the user of the server is not an admin", async () => assert.equal(user.admin, false));

async function setPermissions({ canManage, canOrganize }) {
  const permissions = { canManage, canOrganize, canInvite: false, canManageHousehold: false };
  await admin("PUT", "/households/permissions", { userId: user.id, ...permissions });
}

async function setPrivate(isPrivate) {
  const group = await admin("GET", "/groups/preferences");
  await admin("PUT", "/groups/preferences", { ...group, privateGroup: isPrivate });
  const household = await admin("GET", "/households/preferences");
  await admin("PUT", "/households/preferences", { ...household, privateHousehold: isPrivate });
}

await setPrivate(true);

// ------------------------------------------------------------ the tool groups

async function testOrganizer(one, many) {
  const made = await tool(`create_${one}`, { name: `First ${one}` });
  const found = await tool(`list_${many}`, { search: "First" });
  assert.ok(byId(found.items, made.id), "the list does not show the new item");
  const unused = await tool(`list_unused_${many}`);
  assert.ok(byId(unused, made.id), "the list of unused items does not show the new item");
  await tool(`rename_${one}`, { id: made.id, name: `Second ${one}` });
  const renamed = await tool(`list_${many}`);
  assert.equal(byId(renamed.items, made.id).name, `Second ${one}`);
  await tool(`delete_${one}`, { id: made.id });
  const after = await tool(`list_${many}`);
  assert.equal(byId(after.items, made.id), undefined);
}

async function testVocabulary(one, many) {
  const kept = await tool(`create_${one}`, { name: `Kept ${one}` });
  const twin = await tool(`create_${one}`, { name: `Twin ${one}` });
  const found = await tool(`list_${many}`, { search: "Kept" });
  assert.ok(byId(found.items, kept.id), "the list does not show the new item");
  await tool(`update_${one}`, { id: kept.id, plural_name: "Plural", aliases: ["Other"] });
  const updated = byId((await tool(`list_${many}`)).items, kept.id);
  assert.equal(updated.name, `Kept ${one}`);
  assert.equal(updated.pluralName, "Plural");
  assert.equal(updated.aliases[0].name, "Other");
  await tool(`merge_${many}`, { from_id: twin.id, to_id: kept.id });
  const merged = await tool(`list_${many}`);
  assert.equal(byId(merged.items, twin.id), undefined);
  await tool(`delete_${one}`, { id: kept.id });
  const after = await tool(`list_${many}`);
  assert.equal(byId(after.items, kept.id), undefined);
}

async function testParser() {
  const [line] = await tool("parse_ingredients", { ingredients: ["2 cups flour"] });
  assert.equal(line.ingredient.quantity, 2);
}

async function testRecipes() {
  const food = await tool("create_food", { name: "Courgette" });
  const unit = await tool("create_unit", { name: "Piece" });
  const category = await tool("create_category", { name: "Dinner" });
  const tag = await tool("create_tag", { name: "Quick" });
  const pan = await tool("create_recipe_tool", { name: "Pan" });
  const made = await tool("create_recipe", {
    name: "Courgette Omelette",
    recipe_servings: 2,
    ingredients: [{ quantity: 3, unit, food, note: "sliced" }],
    instructions: [{ text: "Fry it." }],
    categories: [category],
    tags: [tag],
    tools: [pan],
  });
  const recipe = await tool("get_recipe", { slug: made.slug });
  assert.equal(recipe.recipeServings, 2);
  assert.equal(recipe.recipeIngredient[0].food.id, food.id);
  assert.equal(recipe.recipeIngredient[0].unit.id, unit.id);
  assert.equal(recipe.recipeCategory[0].id, category.id);
  assert.equal(recipe.tags[0].id, tag.id);
  assert.equal(recipe.tools[0].id, pan.id);

  await tool("update_recipe", { slug: made.slug, description: "Changed" });
  await tool("rate_recipe", { slug: made.slug, rating: 4, is_favorite: true });
  await tool("mark_recipe_made", { slug: made.slug });
  const [summary] = (await tool("search_recipes", { search: "Courgette", tags: [tag.id] })).items;
  assert.equal(summary.id, made.id);
  assert.equal(summary.description, "Changed");
  assert.equal(summary.rating, 4);
  // Mealie keeps this date with the household and sends it with no recipe, so
  // the last_made of search_recipes is always empty. Its own route has it.
  const { lastMade } = await admin("GET", `/households/self/recipes/${made.slug}`);
  assert.ok(lastMade?.startsWith(today), `mark_recipe_made set the date ${lastMade}`);
  if (summary.last_made === undefined) console.log("     search_recipes gives no last_made");
  assert.equal((await tool("get_recipe", { slug: made.slug })).recipeIngredient.length, 1);

  const copy = await tool("duplicate_recipe", { slug: made.slug, name: "Second Omelette" });
  assert.notEqual(copy.slug, made.slug);
  for (const slug of [copy.slug, made.slug]) {
    await tool("delete_recipe", { slug });
    const { error } = await mcp.call("get_recipe", { slug });
    assert.equal(error, "Resource not found.");
  }
  await tool("delete_food", { id: food.id });
  await tool("delete_unit", { id: unit.id });
  await tool("delete_category", { id: category.id });
  await tool("delete_tag", { id: tag.id });
  await tool("delete_recipe_tool", { id: pan.id });
}

async function testImport() {
  const { slug } = await tool("import_recipe_from_url", { url: `${FIXTURE}/recipe` });
  const recipe = await tool("get_recipe", { slug });
  assert.equal(recipe.name, "Fixture Pancakes");
  assert.equal(recipe.recipeIngredient.length, 3);
  assert.equal(recipe.recipeInstructions.length, 2);
  await tool("delete_recipe", { slug });
}

async function testAssets() {
  const { slug } = await tool("create_recipe", { name: "Recipe With Files" });
  const image = async () => (await tool("get_recipe", { slug })).image;
  await tool("set_recipe_image_from_url", { slug, url: `${FIXTURE}/image.png` });
  assert.ok(await image(), "no image after set_recipe_image_from_url");
  await tool("delete_recipe_image", { slug });
  assert.ok(!(await image()), "the image is still there after delete_recipe_image");
  await tool("upload_recipe_image", { slug, image_base64: png().toString("base64"), extension: "png" });
  assert.ok(await image(), "no image after upload_recipe_image");
  const file = Buffer.from("# Notes\n").toString("base64");
  await tool("upload_recipe_asset", { slug, name: "notes", extension: "md", file_base64: file });
  assert.equal((await tool("get_recipe", { slug })).assets.length, 1);
  await tool("delete_recipe", { slug });
}

async function testCookbooks() {
  const tag = await tool("create_tag", { name: "Freezer" });
  const made = await tool("create_cookbook", { name: "Freezer Menu", tags: [tag.id] });
  assert.ok(byId((await tool("list_cookbooks")).items, made.id), "the list does not show the new cookbook");
  await tool("update_cookbook", { id: made.id, description: "Changed" });
  const cookbook = await tool("get_cookbook", { id: made.id });
  assert.equal(cookbook.description, "Changed");
  assert.match(cookbook.queryFilterString, new RegExp(tag.id));
  await tool("delete_cookbook", { id: made.id });
  assert.equal(byId((await tool("list_cookbooks")).items, made.id), undefined);
  await tool("delete_tag", { id: tag.id });
}

async function testShopping() {
  const made = await tool("create_shopping_list", { name: "First List" });
  const id = made.id;
  const list = async () => tool("get_shopping_list", { id });
  await tool("rename_shopping_list", { id, name: "Second List" });
  assert.equal(byId((await tool("list_shopping_lists")).items, id).name, "Second List");
  await tool("add_shopping_items", { list_id: id, items: [{ note: "milk" }, { note: "bread", quantity: 2 }] });
  const items = (await list()).listItems;
  assert.equal(items.length, 2);
  const bread = items.find((item) => item.note === "bread");
  const milk = items.find((item) => item.note === "milk");
  await tool("update_shopping_item", { id: bread.id, checked: true });
  await tool("delete_shopping_item", { id: milk.id });
  const left = (await list()).listItems;
  assert.equal(left.length, 1);
  assert.equal(left[0].checked, true);
  assert.equal(left[0].quantity, 2);
  const recipe = await tool("create_recipe", { name: "Toast", ingredients: [{ quantity: 1, note: "butter" }] });
  await tool("add_recipe_to_shopping_list", { list_id: id, recipe_id: recipe.id, scale: 2 });
  assert.equal((await list()).listItems.length, 2);
  await tool("delete_recipe", { slug: recipe.slug });
  await tool("delete_shopping_list", { id });
  assert.equal(byId((await tool("list_shopping_lists")).items, id), undefined);
}

async function testMealplans() {
  const recipe = await tool("create_recipe", { name: "Soup", description: "Hot" });
  const made = await tool("create_mealplan_entry", { date: today, entry_type: "lunch", recipe_id: recipe.id });
  assert.ok(byId(await tool("get_todays_meals"), made.id), "the entry is not in the meals of today");
  await tool("update_mealplan_entry", { id: made.id, entry_type: "dinner", text: "Changed" });
  const range = { start_date: today, end_date: today };
  const entry = byId((await tool("get_mealplans", range)).items, made.id);
  assert.equal(entry.entryType, "dinner");
  assert.equal(entry.text, "Changed");
  assert.equal(entry.recipeId, recipe.id);
  const random = await tool("create_random_mealplan_entry", { date: today });
  assert.ok(random.recipeId, "the random entry has no recipe");
  for (const id of [made.id, random.id]) await tool("delete_mealplan_entry", { id });
  assert.equal((await tool("get_mealplans", range)).items.length, 0);
  await tool("delete_recipe", { slug: recipe.slug });
}

const PERMISSIONS = {
  none: { canManage: false, canOrganize: false },
  manage: { canManage: true, canOrganize: false },
  organize: { canManage: false, canOrganize: true },
  "manage and organize": { canManage: true, canOrganize: true },
};

for (const label of ["organize", "manage and organize"]) {
  await setPermissions(PERMISSIONS[label]);
  called = new Set(["get_current_user"]);
  const run = (title, test) => check(`[${label}] ${title}`, test);
  await run("organizers: categories", () => testOrganizer("category", "categories"));
  await run("organizers: tags", () => testOrganizer("tag", "tags"));
  await run("organizers: recipe tools", () => testOrganizer("recipe_tool", "recipe_tools"));
  await run("ingredients: foods", () => testVocabulary("food", "foods"));
  await run("ingredients: units", () => testVocabulary("unit", "units"));
  await run("ingredients: the parser", testParser);
  await run("recipes", testRecipes);
  await run("recipes: import from a URL", testImport);
  await run("recipe-assets", testAssets);
  await run("cookbooks", testCookbooks);
  await run("shopping", testShopping);
  await run("mealplans", testMealplans);
  await run("each tool of tools.json worked", async () => assert.deepEqual([...called].sort(), TOOLS));
}

// ------------------------------------------------------------ the permissions

// For each kind: does Mealie ask for the organize permission, and the tools.
// "key" is the field that names an item.
const KINDS = {
  food: { organize: true, update: ["update_food", { description: "x" }] },
  unit: { organize: true, update: ["update_unit", { description: "x" }] },
  category: { organize: true, update: ["rename_category", { name: "Renamed" }] },
  tag: { organize: true, update: ["rename_tag", { name: "Renamed" }] },
  recipe_tool: { organize: true, update: ["rename_recipe_tool", { name: "Renamed" }] },
  cookbook: { organize: false, update: ["update_cookbook", { description: "x" }] },
  recipe: { organize: false, update: ["update_recipe", { description: "x" }], key: "slug" },
  shopping_list: { organize: false, update: ["rename_shopping_list", { name: "Renamed" }] },
  mealplan_entry: { organize: false, update: ["update_mealplan_entry", { text: "x" }], args: { date: today } },
};

async function testPermissions(label, one, { organize, update, key = "id", args = {} }) {
  const named = (name) => (one === "mealplan_entry" ? { title: name, ...args } : { name, ...args });
  await setPermissions(PERMISSIONS["manage and organize"]);
  const item = await tool(`create_${one}`, named(`Existing ${label}`));
  const target = { [key]: item[key] };
  await setPermissions(PERMISSIONS[label]);
  const works = {
    create: await allowed(`create_${one}`, named(`New ${label}`)),
    update: await allowed(update[0], { ...target, ...update[1] }),
    delete: await allowed(`delete_${one}`, target),
  };
  const words = Object.entries(works).map(([name, ok]) => `${name} ${ok ? "yes" : "no"}`);
  console.log(`     permission ${label}: ${one}: ${words.join(", ")}`);
  const expected = !organize || PERMISSIONS[label].canOrganize;
  assert.deepEqual(works, { create: expected, update: expected, delete: expected });
}

for (const label of Object.keys(PERMISSIONS)) {
  for (const [one, kind] of Object.entries(KINDS)) {
    await check(`[${label}] the permission for ${one}`, () => testPermissions(label, one, kind));
  }
}

// ------------------------------------------------- the recipe of another user

await setPermissions(PERMISSIONS["manage and organize"]);
await check("the recipe of another user: update works, delete is refused by Mealie", async () => {
  const slug = await admin("POST", "/recipes", { name: "Recipe Of Another User" });
  assert.equal(await allowed("update_recipe", { slug, description: "Changed" }), true);
  assert.equal(await allowed("delete_recipe", { slug }), false);
});

// ---------------------------------------------------------------- the privacy

await check("a public recipe and cookbook stay unreadable without a login", async () => {
  const recipe = await tool("create_recipe", { name: "Public Recipe", settings: { public: false } });
  await tool("update_recipe", { slug: recipe.slug, settings: { public: true } });
  assert.equal((await tool("get_recipe", { slug: recipe.slug })).settings.public, true);
  const made = await tool("create_cookbook", { name: "Public Cookbook", public: true });
  const changed = await tool("create_cookbook", { name: "Changed Cookbook", public: false });
  await tool("update_cookbook", { id: changed.id, public: true });
  const cookbooks = [];
  for (const { id } of [made, changed]) cookbooks.push(await tool("get_cookbook", { id }));
  for (const cookbook of cookbooks) assert.equal(cookbook.public, true);

  const paths = ["/recipes", `/recipes/${recipe.slug}`, "/cookbooks"];
  for (const { id, slug } of cookbooks) {
    paths.push(`/cookbooks/${id}`, `/cookbooks/${slug}`, `/recipes?cookbook=${slug}`);
  }
  const explore = `${mealieUrl}/api/explore/groups/${adminUser.groupSlug}`;
  const statuses = async () => {
    const all = {};
    for (const path of paths) all[path] = (await fetch(explore + path)).status;
    return all;
  };
  const all = (status) => Object.fromEntries(paths.map((path) => [path, status]));

  // The control: the same routes show both when the group and household are
  // public, so a 404 below comes from the privacy settings.
  await setPrivate(false);
  assert.deepEqual(await statuses(), all(200), "the control with a public group and household");
  await setPrivate(true);
  assert.deepEqual(await statuses(), all(404), "with a private group and household");
});

// A note in the log, not a check of ADR-094, which covers the explore routes:
// what the media route answers to a visitor who knows the ID of a recipe.
await check("a note on the media route", async () => {
  const { id, slug } = await tool("create_recipe", { name: "Recipe With Image", description: "x" });
  await tool("upload_recipe_image", { slug, image_base64: png().toString("base64"), extension: "png" });
  const res = await fetch(`${mealieUrl}/api/media/recipes/${id}/images/original.webp`);
  console.log(`     private household, image of a recipe by its ID, no login: HTTP ${res.status}`);
});

// --------------------------------------------- the admin and another's recipe

// Last, since the user of the server stays an admin after it. The owner of the
// recipe is a third user, neither an admin nor the user of the server.
await check("an admin deletes the recipe of another user, and a user that is not an admin does not", async () => {
  const other = { username: "other-test", password: randomUUID() };
  await admin("POST", "/admin/users", {
    ...other,
    fullName: "Other test",
    email: "other-test@example.com",
    group: adminUser.group,
    household: adminUser.household,
    admin: false,
  });
  const owner = await login(mealieUrl, other);
  const self = await owner("GET", "/users/self");
  assert.equal(self.admin, false);
  assert.equal(self.householdId, adminUser.householdId);
  assert.notEqual(self.id, user.id);
  const slug = await owner("POST", "/recipes", { name: "Recipe Of The Other User" });
  assert.equal((await owner("GET", `/recipes/${slug}`)).userId, self.id);

  assert.equal((await tool("get_current_user")).admin, false);
  assert.equal(await allowed("delete_recipe", { slug }), false, "a user that is not an admin");
  assert.equal((await owner("GET", `/recipes/${slug}`)).slug, slug, "the recipe after the refused delete");

  const account = await admin("GET", `/admin/users/${user.id}`);
  await admin("PUT", `/admin/users/${user.id}`, { ...account, admin: true });
  assert.equal((await tool("get_current_user")).admin, true);
  await tool("delete_recipe", { slug });
  await assert.rejects(owner("GET", `/recipes/${slug}`), /HTTP 404/);
});

if (failures.length > 0) {
  console.log(`\n${failures.length} failed:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log("\nall checks passed");
