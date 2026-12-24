// The hosted server as a process: nothing one caller does may end it for the others.
import { createServer, type Server } from "node:http";
import { type AddressInfo, connect } from "node:net";
import { afterAll, beforeAll, expect, it } from "vitest";
import { toNode } from "../src/node.ts";

let server: Server;
let port = 0;
const lost: unknown[] = [];
const onLost = (error: unknown) => lost.push(error);

beforeAll(async () => {
  process.on("unhandledRejection", onLost);
  const serve = toNode(async (request) => new Response(`${request.method} ${await request.text()}`));
  server = createServer((req, res) => void serve(req, res));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => {
  process.off("unhandledRejection", onLost);
  server.close();
});

/** What comes back for bytes sent as they are; `hangUp` closes the connection right after. */
const raw = (bytes: string, hangUp = false) =>
  new Promise<string>((done) => {
    let got = "";
    const socket = connect(port, "127.0.0.1", () => {
      socket.write(bytes);
      if (hangUp) setTimeout(() => socket.destroy(), 20);
    });
    socket.on("data", (d) => {
      got += d;
      socket.end();
    });
    socket.on("close", () => done(got));
  });

it("answers a method it does not know, and outlives a dropped upload", async () => {
  expect(await raw("TRACE / HTTP/1.1\r\nHost: x\r\n\r\n")).toMatch(/^HTTP\/1.1 405/);
  await raw("POST /token HTTP/1.1\r\nHost: x\r\nContent-Length: 100\r\n\r\nabc", true);
  const res = await fetch(`http://127.0.0.1:${port}/`, { method: "POST", body: "still here" });
  expect(await res.text()).toBe("POST still here");
  expect(lost).toEqual([]);
});

it("refuses a body that is too long", async () => {
  const res = await fetch(`http://127.0.0.1:${port}/`, { method: "POST", body: "x".repeat(1_100_000) }).catch(
    () => null,
  );
  expect(res === null || res.status === 413).toBe(true);
});
