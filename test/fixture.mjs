// A web site for the two tools that make Mealie fetch a URL: a recipe page with
// schema.org data, and an image. bin/image-test runs it next to Mealie, so the
// test needs no site on the internet.
import { createServer } from "node:http";
import { png } from "./png.mjs";

const recipe = {
  "@context": "https://schema.org",
  "@type": "Recipe",
  name: "Fixture Pancakes",
  image: "http://fixture:8080/image.png",
  recipeYield: "4 servings",
  recipeIngredient: ["200 g flour", "2 eggs", "300 ml milk"],
  recipeInstructions: [
    { "@type": "HowToStep", text: "Mix the batter." },
    { "@type": "HowToStep", text: "Fry the pancakes." },
  ],
};
const data = JSON.stringify(recipe);
const page = `<!doctype html>
<html lang="en">
<head><title>Fixture Pancakes</title><script type="application/ld+json">${data}</script></head>
<body><h1>Fixture Pancakes</h1></body>
</html>
`;

const server = createServer((req, res) => {
  if (req.url === "/recipe") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page);
  } else if (req.url === "/image.png") {
    res.writeHead(200, { "content-type": "image/png" }).end(png());
  } else {
    res.writeHead(404).end();
  }
});
server.listen(8080, "0.0.0.0");
process.once("SIGTERM", () => process.exit(0));
