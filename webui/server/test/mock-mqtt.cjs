const Module = require("node:module");
const { EventEmitter } = require("node:events");
const originalLoad = Module._load;

Module._load = function (request, parent, isMain) {
  if (request !== "mqtt") return originalLoad.call(this, request, parent, isMain);
  return {
    connect() {
      const client = new EventEmitter();
      client.connected = true;
      client.subscribe = (topics, callback) => callback(null, topics.map(topic => ({ topic, qos: 0 })));
      client.publish = (topic, payload, callback) => {
        callback(null);
        const command = JSON.parse(payload);
        setImmediate(() => client.emit("message", "ack/train", Buffer.from(JSON.stringify({
          deviceId: "other", commandId: command.commandId, ok: true
        }))));
        if (command.function === "move_forward") return;
        if (command.function === "off") {
          setImmediate(() => client.emit("message", "availability/unit", Buffer.from("offline")));
          return;
        }
        setImmediate(() => client.emit("message", `ack/${topic}`, Buffer.from(JSON.stringify({
          deviceId: topic,
          commandId: command.commandId,
          ok: command.function !== "break",
          ...(command.function === "break" ? { error: "Motor error" } : {})
        }))));
      };
      setImmediate(() => {
        client.emit("connect");
        client.emit("message", "availability/unit", Buffer.from("online"));
        client.emit("message", "report/unit", Buffer.from("{"));
        client.emit("message", "report/unit", Buffer.from(JSON.stringify({
          id: "unit", devices: [{ id: "train", capabilities: [
            { id: "motor", type: "train", value: "", operations: ["move_forward", "move_backward", "break"], parameters: { speed: { minimum: 0, maximum: 100 } } },
            { id: "switch", type: "switch", value: "", operations: ["on", "off"], parameters: {} }
          ] }, { id: "train", category: "train", capabilities: [
            { id: "ota", type: "ota", value: "", operations: ["update"], parameters: { transport: null, maximumSize: null } }
          ] }]
        })));
        client.emit("message", "report/unit", Buffer.from(JSON.stringify({
          id: "unit", devices: [
            { id: "train", category: "train", capabilities: [] },
            { id: "train", category: "station", capabilities: [] }
          ]
        })));
        client.emit("message", "report/other", Buffer.from(JSON.stringify({
          id: "unit", devices: []
        })));
        client.emit("message", "state/train", Buffer.from("{"));
        client.emit("message", "state/train", Buffer.from(JSON.stringify({
          id: "train", ok: true, command: null, description: null, speed: 50, direction: "forward"
        })));
        client.emit("message", "state/other", Buffer.from(JSON.stringify({
          id: "train", ok: true, command: null, description: null, speed: 1, direction: "forward"
        })));
      });
      return client;
    }
  };
};
