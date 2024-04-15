FROM oven/bun

WORKDIR /app

COPY src/ .
COPY package.json .
COPY bun.lockb .
COPY tsconfig.json .
COPY tsconfig.node.json .
COPY vite.config.ts .
COPY index.html .

RUN bun install --ignore-scripts

CMD [ "bun", "run", "dev", "--host" ]