const path = require("path");

require("dotenv").config({ path: path.join(__dirname, "config.env") });

const http = require("http");
const { Server } = require("socket.io");

const server = http.createServer();
const io = new Server(server, {
  cors: {
    origin: "http://localhost:3000",
  },
});

io.on("connection", (socket) => {
  // Add "join", "chat message", "personal message", and "disconnect" handlers here.
});

server.listen(process.env.PORT);

module.exports = server;
