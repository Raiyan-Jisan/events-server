# Sohojog Server

REST API for Sohojog, a community platform for social service events. Built with Express.js and MongoDB, protected with JWT verification (BetterAuth JWKS).

**Live API:** https://sohojog-events-server.vercel.app
**Client repository:** https://github.com/Raiyan-Jisan/events-client

## API Routes

| Method | Route | Access | Description |
|---|---|---|---|
| GET | `/events` | Public | Upcoming events (`limit`, `type`, `search`) |
| GET | `/events/:id` | Public | Single event details |
| GET | `/events/:id/participants` | Public | Number of people who joined |
| GET | `/stats` | Public | Live platform numbers |
| POST | `/events` | JWT | Create an event |
| GET | `/my-events` | JWT | Events created by the user |
| PUT | `/events/:id` | JWT, owner only | Update an event |
| DELETE | `/events/:id` | JWT, owner only | Delete an event |
| POST | `/events/:id/join` | JWT | Join an event |
| DELETE | `/events/:id/join` | JWT | Leave an event |
| GET | `/events/:id/joined` | JWT | Check if the user joined |
| GET | `/my-joined-events` | JWT | Joined events sorted by date |

## Run Locally

1. Run `npm install`
2. Create a `.env` file with `MONGODB_URI` and `CLIENT_URL`
3. Run `npm run dev`