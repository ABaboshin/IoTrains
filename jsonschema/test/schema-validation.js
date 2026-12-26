const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Ajv = require("ajv");

const ajv = new Ajv({ strict: false });
ajv.addMetaSchema(require("ajv/dist/refs/json-schema-draft-06.json"));
for (const name of ["capabilitytype", "capability", "devicecategory", "device", "function", "command", "state", "traincommand", "filecommand", "acknowledgement"]) {
  const schema = JSON.parse(fs.readFileSync(path.join(__dirname, "..", `${name}.json`), "utf8"));
  ajv.addSchema(schema, `${name}.json`);
}

const validDevice = ajv.getSchema("device.json");
for (const category of ["train", "station", "turnout", null]) {
  assert(validDevice({ id: "example", category, capabilities: [] }));
}
assert(validDevice({ id: "legacy", capabilities: [] }));
for (const category of ["player", "", 1]) {
  assert(!validDevice({ id: "invalid", category, capabilities: [] }));
}
assert(validDevice({
  id: "train",
  capabilities: [
    { id: "motor", type: "train", value: "", operations: ["break"], parameters: {} },
    { id: "light:fwd", type: "light", value: "fwd", operations: ["on"], parameters: {} }
  ]
}));
assert(!validDevice({
  id: "train",
  capabilities: [
    { id: "motor", type: "train", value: "", operations: ["break"], parameters: {} },
    { id: "bad", type: "invalid", value: "fwd", operations: [], parameters: {} }
  ]
}));
assert(validDevice({
  id: "train",
  capabilities: [{ id: "ota", type: "ota", value: "", operations: ["update"],
    parameters: { transport: "mqtt", maximumSize: 2097152 } }]
}));
assert(validDevice({
  id: "train",
  capabilities: [{ id: "ota", type: "ota", value: "", operations: ["update"],
    parameters: { transport: null, maximumSize: null } }]
}));
assert(!validDevice({
  id: "train",
  capabilities: [{ id: "ota", type: "ota", value: "", operations: ["update"],
    parameters: { transport: "mqtt", maximumSize: 0 } }]
}));

const validTrain = ajv.getSchema("traincommand.json");
for (const speed of [0, 100]) assert(validTrain({ speed }));
for (const speed of [-1, 101, 2.5]) assert(!validTrain({ speed }));

const validState = ajv.getSchema("state.json");
assert(validState({ id: "train", ok: true, command: null, description: null }));
assert(!validState({ id: "train", ok: true, description: 123 }));

const validAck = ajv.getSchema("acknowledgement.json");
assert(validAck({ commandId: "12345678-1234-1234-1234-123456789abc", deviceId: "train", ok: true }));
assert(!validAck({ commandId: "invalid", deviceId: "train", ok: true }));
assert(!validAck({ commandId: "12345678-1234-1234-1234-123456789abc", ok: true }));

const validFile = ajv.getSchema("filecommand.json");
assert(validFile({ name: "whistle.mp3", url: "server-file:example" }));
assert(!validFile({ name: "../whistle.mp3" }));
assert(!validFile({ name: "a".repeat(27) + ".mp3" }));
assert(!validFile({ name: "firmware.bin" }));
