# Socket.IO chat server

Implement the server side of a chat application. Users talk in the room named `"chat"`.

The React client is already in `client/`. Event names and payloads below match `client/src/Chat.js`.

## Run the project

1. In `server/`, run `npm install` and `npm start`.
2. In `client/`, run `npm install` and `npm start`.
3. Open the client at `http://localhost:3000`.

| App | URL | Config |
| --- | --- | --- |
| Client | `http://localhost:3000` | `client/.env` → `REACT_APP_SOCKET_SERVER` |
| Server | `http://localhost:3001` | `server/config.env` → `PORT=3001` |

## Server setup

`server/index.js` already loads `PORT`, starts Socket.IO, and exports the server. Keep that contract:

- Read `PORT` from `server/config.env`.
- Listen on that port.
- Allow the client origin `http://localhost:3000`.
- Export the listening server. The exported value must have `close()`: the `http.Server` or the Socket.IO `Server`.

`npm test` in `server/` loads `index.js` and connects to `http://localhost:${PORT}`.

Add the chat logic in the `"connection"` handler.

## Incoming events

| Event | When it arrives | Payload |
| --- | --- | --- |
| `"connection"` | A client opens a socket | the socket |
| `"join"` | A user enters the chat | user name as a string |
| `"chat message"` | A user writes to everyone | message as a string |
| `"personal message"` | A user writes to one person | `{ to, message }` |
| `"disconnect"` | The socket closes | none |

`"personal message"` payload:

```json
{
  "to": "receiver name",
  "message": "text"
}
```

After `"name taken"`, the same socket may send `"join"` again with another name.

## Outgoing events

| Event | Send to | Payload |
| --- | --- | --- |
| `"name taken"` | the current socket | none |
| `"user joined"` | every socket in `"chat"` | joined user name |
| `"user left"` | every remaining socket in `"chat"` | disconnected user name |
| `"user list"` | every socket in `"chat"` | array of user names |
| `"chat message"` | every socket in `"chat"` except the sender | `{ name, message }` |
| `"personal message"` | the socket of the receiver | `{ name, message }` |

Message payload for both `"chat message"` and `"personal message"`:

```json
{
  "name": "sender name",
  "message": "text"
}
```

`"user list"` order does not matter.

## Rules

**Join**

- If the name is empty or already used, emit `"name taken"` to that socket.
- Do not add a rejected socket to `"chat"`.
- Do not put a rejected name in the user list.
- On a successful join, add the socket to `"chat"`, then emit `"user joined"` and `"user list"` to the room.
- The first user in the room receives a list with their own name.

**Messages**

- Emit `"chat message"` from the `"chat message"` handler.
- Emit `"personal message"` from the `"personal message"` handler, only to the receiver.

**Disconnect**

- If the socket had joined, remove the user, free the name, then emit `"user left"` and `"user list"` to the room.
- If the socket never joined, leave the room unchanged and do not emit `"user left"`.

**Room**

- A socket that has not joined `"chat"` stays outside the room.
- Sockets outside `"chat"` do not receive room events.

## Demo

![Working chat application](readme-files/socket.io%20demo.gif)
