# IUDX DP Pipeline UI (Version 2)

Before starting the application, [ensure that you have Bun installed on your system.](https://bun.sh/docs/installation)

## Installing dependencies

```zsh
bun install
```

## Start the application

```zsh
bun run dev
```

Open <code>http://localhost:5173</code> to access the application.

## Build the application for deployment

```zsh
bun run build
```

# Starting the Flask server

Run the following commands to start the server

```zsh
cd server
source venv/bin/activate
flask --app scripts/app.py run
```

# Using Docker Compose

Build the application using

```zsh
cd setup
docker-compose build
```

Run the application

```zsh
docker-compose up -d
```

Bring down the containers using

```zsh
docker-compose down -v
```
