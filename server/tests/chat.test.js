const path = require("path");

require("dotenv").config({ path: path.join(__dirname, "../config.env") });

const Client = require("socket.io-client");

const connectionUrl = `http://localhost:${process.env.PORT}`;
const CONNECT_TIMEOUT_MS = 1000;
const EVENT_TIMEOUT_MS = 800;
const SILENCE_MS = 300;

function connect() {
  return new Promise((resolve, reject) => {
    const socket = new Client(connectionUrl, {
      forceNew: true,
      reconnection: false,
    });

    const timer = setTimeout(() => {
      socket.close();
      reject(new Error(`Could not connect to ${connectionUrl}`));
    }, CONNECT_TIMEOUT_MS);

    socket.on("connect", () => {
      clearTimeout(timer);
      resolve(socket);
    });

    socket.on("connect_error", (error) => {
      clearTimeout(timer);
      socket.close();
      reject(
        new Error(`Could not connect to ${connectionUrl}: ${error.message}`)
      );
    });
  });
}

function waitForEvent(socket, eventName, timeoutMs = EVENT_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, onEvent);
      reject(
        new Error(`Expected "${eventName}" within ${timeoutMs}ms`)
      );
    }, timeoutMs);

    function onEvent(payload) {
      clearTimeout(timer);
      resolve(payload);
    }

    socket.once(eventName, onEvent);
  });
}

function collectEvents(socket, eventName) {
  const received = [];
  const onEvent = (payload) => {
    received.push(payload);
  };
  socket.on(eventName, onEvent);
  return {
    received,
    stop() {
      socket.off(eventName, onEvent);
    },
  };
}

function wait(timeoutMs) {
  return new Promise((resolve) => {
    setTimeout(resolve, timeoutMs);
  });
}

function sortedNames(names) {
  return [...names].sort();
}

async function joinChat(socket, name) {
  const userList = waitForEvent(socket, "user list");
  socket.emit("join", name);
  return userList;
}

describe("socket.io chat server", () => {
  let server;
  const sockets = [];

  async function openSocket() {
    const socket = await connect();
    sockets.push(socket);
    return socket;
  }

  beforeAll(() => {
    server = require("../index");
    if (!server || typeof server.close !== "function") {
      throw new Error(
        "index.js must export the listening server with a close() method"
      );
    }
    if (!process.env.PORT) {
      throw new Error("PORT is missing from server/config.env");
    }
  });

  afterEach(async () => {
    while (sockets.length) {
      sockets.pop().close();
    }
    await wait(100);
  });

  afterAll((done) => {
    if (server && typeof server.close === "function") {
      server.close(done);
      return;
    }
    done();
  });

  test("rejects a join with an empty name", async () => {
    const socket = await openSocket();
    const nameTaken = waitForEvent(socket, "name taken");
    socket.emit("join", "");
    await nameTaken;
  });

  test("rejects a join with a name that is already used", async () => {
    const first = await openSocket();
    await joinChat(first, "alice");

    const second = await openSocket();
    const nameTaken = waitForEvent(second, "name taken");
    second.emit("join", "alice");
    await nameTaken;
  });

  test("sends the first user a list with their own name", async () => {
    const socket = await openSocket();
    const userList = await joinChat(socket, "alice");
    expect(sortedNames(userList)).toEqual(["alice"]);
  });

  test("lets the same socket join after a rejected name", async () => {
    const first = await openSocket();
    await joinChat(first, "alice");

    const second = await openSocket();
    const nameTaken = waitForEvent(second, "name taken");
    second.emit("join", "alice");
    await nameTaken;

    const userList = await joinChat(second, "bob");
    expect(sortedNames(userList)).toEqual(["alice", "bob"]);
  });

  test("does not add a rejected socket to the chat room", async () => {
    const first = await openSocket();
    await joinChat(first, "alice");

    const rejected = await openSocket();
    const nameTaken = waitForEvent(rejected, "name taken");
    rejected.emit("join", "alice");
    await nameTaken;

    const rejectedJoins = collectEvents(rejected, "user joined");
    const rejectedLists = collectEvents(rejected, "user list");
    const firstSeesJoin = waitForEvent(first, "user joined");
    const firstSeesList = waitForEvent(first, "user list");

    const third = await openSocket();
    third.emit("join", "carol");

    await expect(firstSeesJoin).resolves.toBe("carol");
    expect(sortedNames(await firstSeesList)).toEqual(["alice", "carol"]);
    await wait(SILENCE_MS);
    expect(rejectedJoins.received).toEqual([]);
    expect(rejectedLists.received).toEqual([]);
    rejectedJoins.stop();
    rejectedLists.stop();
  });

  test("sends the user list to every socket in the chat room on join", async () => {
    const first = await openSocket();
    await joinChat(first, "alice");

    const second = await openSocket();
    const firstSeesList = waitForEvent(first, "user list");
    const secondList = await joinChat(second, "bob");
    const firstList = await firstSeesList;

    expect(sortedNames(secondList)).toEqual(["alice", "bob"]);
    expect(sortedNames(firstList)).toEqual(["alice", "bob"]);
  });

  test("announces a joined user to every socket in the chat room", async () => {
    const first = await openSocket();
    await joinChat(first, "alice");

    const second = await openSocket();
    const firstSeesJoin = waitForEvent(first, "user joined");
    const secondSeesJoin = waitForEvent(second, "user joined");
    second.emit("join", "bob");

    await expect(firstSeesJoin).resolves.toBe("bob");
    await expect(secondSeesJoin).resolves.toBe("bob");
  });

  test("keeps sockets that have not joined outside the chat room", async () => {
    const member = await openSocket();
    await joinChat(member, "alice");

    const outsider = await openSocket();
    const outsiderJoins = collectEvents(outsider, "user joined");
    const outsiderLists = collectEvents(outsider, "user list");

    const memberSeesJoin = waitForEvent(member, "user joined");
    const joined = await openSocket();
    joined.emit("join", "bob");
    await memberSeesJoin;
    await wait(SILENCE_MS);

    expect(outsiderJoins.received).toEqual([]);
    expect(outsiderLists.received).toEqual([]);
    outsiderJoins.stop();
    outsiderLists.stop();
  });

  test("announces a leaving user and updates the user list", async () => {
    const first = await openSocket();
    await joinChat(first, "alice");

    const second = await openSocket();
    await joinChat(second, "bob");

    const third = await openSocket();
    await joinChat(third, "carol");

    const firstSeesLeft = waitForEvent(first, "user left");
    const secondSeesLeft = waitForEvent(second, "user left");
    const firstSeesList = waitForEvent(first, "user list");
    const secondSeesList = waitForEvent(second, "user list");

    third.close();

    await expect(firstSeesLeft).resolves.toBe("carol");
    await expect(secondSeesLeft).resolves.toBe("carol");
    expect(sortedNames(await firstSeesList)).toEqual(["alice", "bob"]);
    expect(sortedNames(await secondSeesList)).toEqual(["alice", "bob"]);
  });

  test("frees a user name after that user disconnects", async () => {
    const first = await openSocket();
    await joinChat(first, "alice");

    const second = await openSocket();
    await joinChat(second, "bob");

    const firstSeesLeft = waitForEvent(first, "user left");
    second.close();
    await expect(firstSeesLeft).resolves.toBe("bob");

    const reused = await openSocket();
    const userList = await joinChat(reused, "bob");
    expect(sortedNames(userList)).toEqual(["alice", "bob"]);
  });

  test("does not announce a leave for a socket that never joined", async () => {
    const member = await openSocket();
    await joinChat(member, "alice");

    const outsider = await openSocket();
    const leftEvents = collectEvents(member, "user left");
    outsider.close();
    await wait(SILENCE_MS);
    expect(leftEvents.received).toEqual([]);
    leftEvents.stop();

    const joined = await openSocket();
    const userList = await joinChat(joined, "bob");
    expect(sortedNames(userList)).toEqual(["alice", "bob"]);
  });

  test("broadcasts a chat message to the rest of the room", async () => {
    const first = await openSocket();
    const second = await openSocket();
    const third = await openSocket();
    await joinChat(first, "alice");
    await joinChat(second, "bob");
    await joinChat(third, "carol");

    const firstReceives = waitForEvent(first, "chat message");
    const secondReceives = waitForEvent(second, "chat message");
    const senderMessages = collectEvents(third, "chat message");

    third.emit("chat message", "Hello all");

    await expect(firstReceives).resolves.toEqual({
      name: "carol",
      message: "Hello all",
    });
    await expect(secondReceives).resolves.toEqual({
      name: "carol",
      message: "Hello all",
    });
    await wait(SILENCE_MS);
    expect(senderMessages.received).toEqual([]);
    senderMessages.stop();
  });

  test("does not deliver a chat message to a socket outside the room", async () => {
    const sender = await openSocket();
    const member = await openSocket();
    const outsider = await openSocket();
    await joinChat(sender, "alice");
    await joinChat(member, "bob");

    const memberReceives = waitForEvent(member, "chat message");
    const outsiderMessages = collectEvents(outsider, "chat message");
    sender.emit("chat message", "Hello all");

    await expect(memberReceives).resolves.toEqual({
      name: "alice",
      message: "Hello all",
    });
    await wait(SILENCE_MS);
    expect(outsiderMessages.received).toEqual([]);
    outsiderMessages.stop();
  });

  test("delivers a personal message only to the named receiver", async () => {
    const first = await openSocket();
    const second = await openSocket();
    const third = await openSocket();
    await joinChat(first, "alice");
    await joinChat(second, "bob");
    await joinChat(third, "carol");

    const receiverGetsMessage = waitForEvent(first, "personal message");
    const otherUserMessages = collectEvents(second, "personal message");
    const senderMessages = collectEvents(third, "personal message");

    third.emit("personal message", {
      to: "alice",
      message: "Hello alice",
    });

    await expect(receiverGetsMessage).resolves.toEqual({
      name: "carol",
      message: "Hello alice",
    });
    await wait(SILENCE_MS);
    expect(otherUserMessages.received).toEqual([]);
    expect(senderMessages.received).toEqual([]);
    otherUserMessages.stop();
    senderMessages.stop();
  });
});
