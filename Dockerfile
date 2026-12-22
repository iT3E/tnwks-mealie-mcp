# The Mealie server of the household agent (README.md): mealie-mcp by daften,
# built from the source of one upstream release at its commit, and served over
# Streamable HTTP. No URL of a Mealie and no token is in the image: tnwks-ops
# sets MEALIE_URL and MEALIE_API_TOKEN at run time. The design is effort 0021
# in tnwks-coe.

# The upstream release. Renovate moves both lines on a new release
# (.github/renovate.json5); the build fetches the commit, not the tag.
# renovate: datasource=github-tags depName=daften/mealie-mcp
ARG UPSTREAM_VERSION=v1.1.0
ARG UPSTREAM_COMMIT=d6c1400c875ff605af7a63e1014a087826fe61d8

FROM docker.io/library/node:24.22.3-trixie-slim@sha256:4d00acb4bcc42c454c4eb801526f7ad7f772ea3bd4fd168c5cc2e384abcbb9d4 AS build
ARG UPSTREAM_COMMIT
ADD https://github.com/daften/mealie-mcp.git#${UPSTREAM_COMMIT} /src
WORKDIR /src
# Exact versions and integrity hashes from the upstream lock file, and no
# install script (upstream has one, for its git hooks). Then the TypeScript
# build of upstream, and only the production packages stay.
RUN npm ci --ignore-scripts --no-audit --no-fund \
 && npm run build \
 && npm prune --omit=dev --ignore-scripts --no-audit --no-fund \
 && npm cache clean --force && rm -rf /root/.npm

FROM docker.io/library/node:24.22.3-trixie-slim@sha256:4d00acb4bcc42c454c4eb801526f7ad7f772ea3bd4fd168c5cc2e384abcbb9d4

ARG VERSION=dev
ARG REVISION=unknown
ARG UPSTREAM_VERSION

LABEL org.opencontainers.image.title="tnwks-mealie-mcp" \
      org.opencontainers.image.description="mealie-mcp ${UPSTREAM_VERSION} over Streamable HTTP, with all its tools" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${REVISION}"

WORKDIR /app
# The server reads its version from package.json next to dist/.
COPY --from=build /src/package.json /src/LICENSE ./
COPY --from=build /src/node_modules/ ./node_modules/
COPY --from=build /src/dist/ ./dist/

# MCP_PRESET=full gives each tool of upstream: the default of upstream is a
# part of them. MCP_GROUPS and MCP_READ_ONLY stay unset, since each takes tools
# away. tools.json has the names, and bin/image-test checks them. The server
# writes no file in this mode, so the root file system can be read-only.
ENV NODE_ENV=production \
    HOME=/tmp \
    MCP_PRESET=full
USER 1000:1000
EXPOSE 3000
# No entrypoint script of the base image: node starts the server itself, and
# no shell runs at a start. With --port, a port in use is an error; without it
# upstream takes the next free one.
ENTRYPOINT []
CMD ["node", "dist/index.js", "--transport", "http", "--host", "0.0.0.0", "--port", "3000"]
