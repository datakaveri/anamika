FROM oven/bun

WORKDIR /app

COPY . .

RUN bun install --ignore-scripts

EXPOSE 5173

CMD [ "bun", "run", "dev", "--host" ]