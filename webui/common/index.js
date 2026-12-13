// To parse this data:
//
//   import { Convert, Function, CapabilityType, ControlUnit, DeviceInfo, State, Acknowledgement, TrainState, EventType, Event, TrainCommand, Mp3Command, LightCommand, OtaCommand } from "./file";
//
//   const function = Convert.toFunction(json);
//   const capabilityType = Convert.toCapabilityType(json);
//   const controlUnit = Convert.toControlUnit(json);
//   const deviceInfo = Convert.toDeviceInfo(json);
//   const state = Convert.toState(json);
//   const acknowledgement = Convert.toAcknowledgement(json);
//   const trainState = Convert.toTrainState(json);
//   const eventType = Convert.toEventType(json);
//   const event = Convert.toEvent(json);
//   const trainCommand = Convert.toTrainCommand(json);
//   const mp3Command = Convert.toMp3Command(json);
//   const lightCommand = Convert.toLightCommand(json);
//   const otaCommand = Convert.toOtaCommand(json);
//
// These functions will throw an error if the JSON doesn't
// match the expected interface, even if the JSON is valid.
export var Function;
(function (Function) {
    Function["Break"] = "break";
    Function["MoveBackward"] = "move_backward";
    Function["MoveForward"] = "move_forward";
    Function["Off"] = "off";
    Function["On"] = "on";
    Function["PlayID"] = "play_id";
    Function["PlayURL"] = "play_url";
    Function["StopPlay"] = "stop_play";
    Function["TurnoutPos1"] = "turnout_pos1";
    Function["TurnoutPos2"] = "turnout_pos2";
    Function["Update"] = "update";
})(Function || (Function = {}));
export var CapabilityType;
(function (CapabilityType) {
    CapabilityType["Detector"] = "detector";
    CapabilityType["Light"] = "light";
    CapabilityType["Ota"] = "ota";
    CapabilityType["PlayID"] = "play_id";
    CapabilityType["PlayURL"] = "play_url";
    CapabilityType["Player"] = "player";
    CapabilityType["StopPlay"] = "stop_play";
    CapabilityType["Switch"] = "switch";
    CapabilityType["Train"] = "train";
    CapabilityType["Turnout"] = "turnout";
})(CapabilityType || (CapabilityType = {}));
export var Direction;
(function (Direction) {
    Direction["Backward"] = "backward";
    Direction["Forward"] = "forward";
    Direction["Stop"] = "stop";
})(Direction || (Direction = {}));
export var EventType;
(function (EventType) {
    EventType["Train"] = "train";
})(EventType || (EventType = {}));
// Converts JSON strings to/from your types
// and asserts the results of JSON.parse at runtime
export class Convert {
    static toFunction(json) {
        return cast(JSON.parse(json), r("Function"));
    }
    static functionToJson(value) {
        return JSON.stringify(uncast(value, r("Function")), null, 2);
    }
    static toCapabilityType(json) {
        return cast(JSON.parse(json), r("CapabilityType"));
    }
    static capabilityTypeToJson(value) {
        return JSON.stringify(uncast(value, r("CapabilityType")), null, 2);
    }
    static toControlUnit(json) {
        return cast(JSON.parse(json), r("ControlUnit"));
    }
    static controlUnitToJson(value) {
        return JSON.stringify(uncast(value, r("ControlUnit")), null, 2);
    }
    static toDeviceInfo(json) {
        return cast(JSON.parse(json), r("DeviceInfo"));
    }
    static deviceInfoToJson(value) {
        return JSON.stringify(uncast(value, r("DeviceInfo")), null, 2);
    }
    static toState(json) {
        return cast(JSON.parse(json), r("State"));
    }
    static stateToJson(value) {
        return JSON.stringify(uncast(value, r("State")), null, 2);
    }
    static toAcknowledgement(json) {
        return cast(JSON.parse(json), r("Acknowledgement"));
    }
    static acknowledgementToJson(value) {
        return JSON.stringify(uncast(value, r("Acknowledgement")), null, 2);
    }
    static toTrainState(json) {
        return cast(JSON.parse(json), r("TrainState"));
    }
    static trainStateToJson(value) {
        return JSON.stringify(uncast(value, r("TrainState")), null, 2);
    }
    static toEventType(json) {
        return cast(JSON.parse(json), r("EventType"));
    }
    static eventTypeToJson(value) {
        return JSON.stringify(uncast(value, r("EventType")), null, 2);
    }
    static toEvent(json) {
        return cast(JSON.parse(json), r("Event"));
    }
    static eventToJson(value) {
        return JSON.stringify(uncast(value, r("Event")), null, 2);
    }
    static toTrainCommand(json) {
        return cast(JSON.parse(json), r("TrainCommand"));
    }
    static trainCommandToJson(value) {
        return JSON.stringify(uncast(value, r("TrainCommand")), null, 2);
    }
    static toMp3Command(json) {
        return cast(JSON.parse(json), r("Mp3Command"));
    }
    static mp3CommandToJson(value) {
        return JSON.stringify(uncast(value, r("Mp3Command")), null, 2);
    }
    static toLightCommand(json) {
        return cast(JSON.parse(json), r("LightCommand"));
    }
    static lightCommandToJson(value) {
        return JSON.stringify(uncast(value, r("LightCommand")), null, 2);
    }
    static toOtaCommand(json) {
        return cast(JSON.parse(json), r("OtaCommand"));
    }
    static otaCommandToJson(value) {
        return JSON.stringify(uncast(value, r("OtaCommand")), null, 2);
    }
}
function invalidValue(typ, val, key, parent = '') {
    const prettyTyp = prettyTypeName(typ);
    const parentText = parent ? ` on ${parent}` : '';
    const keyText = key ? ` for key "${key}"` : '';
    throw Error(`Invalid value${keyText}${parentText}. Expected ${prettyTyp} but got ${JSON.stringify(val)}`);
}
function prettyTypeName(typ) {
    if (Array.isArray(typ)) {
        if (typ.length === 2 && typ[0] === undefined) {
            return `an optional ${prettyTypeName(typ[1])}`;
        }
        else {
            return `one of [${typ.map(a => { return prettyTypeName(a); }).join(", ")}]`;
        }
    }
    else if (typeof typ === "object" && typ.literal !== undefined) {
        return typ.literal;
    }
    else {
        return typeof typ;
    }
}
function jsonToJSProps(typ) {
    if (typ.jsonToJS === undefined) {
        const map = {};
        typ.props.forEach((p) => map[p.json] = { key: p.js, typ: p.typ });
        typ.jsonToJS = map;
    }
    return typ.jsonToJS;
}
function jsToJSONProps(typ) {
    if (typ.jsToJSON === undefined) {
        const map = {};
        typ.props.forEach((p) => map[p.js] = { key: p.json, typ: p.typ });
        typ.jsToJSON = map;
    }
    return typ.jsToJSON;
}
function transform(val, typ, getProps, key = '', parent = '') {
    function transformPrimitive(typ, val) {
        if (typeof typ === typeof val)
            return val;
        return invalidValue(typ, val, key, parent);
    }
    function transformUnion(typs, val) {
        // val must validate against one typ in typs
        const l = typs.length;
        for (let i = 0; i < l; i++) {
            const typ = typs[i];
            try {
                return transform(val, typ, getProps);
            }
            catch (_) { }
        }
        return invalidValue(typs, val, key, parent);
    }
    function transformEnum(cases, val) {
        if (cases.indexOf(val) !== -1)
            return val;
        return invalidValue(cases.map(a => { return l(a); }), val, key, parent);
    }
    function transformArray(typ, val) {
        // val must be an array with no invalid elements
        if (!Array.isArray(val))
            return invalidValue(l("array"), val, key, parent);
        return val.map(el => transform(el, typ, getProps));
    }
    function transformDate(val) {
        if (val === null) {
            return null;
        }
        const d = new Date(val);
        if (isNaN(d.valueOf())) {
            return invalidValue(l("Date"), val, key, parent);
        }
        return d;
    }
    function transformObject(props, additional, val) {
        if (val === null || typeof val !== "object" || Array.isArray(val)) {
            return invalidValue(l(ref || "object"), val, key, parent);
        }
        const result = {};
        Object.getOwnPropertyNames(props).forEach(key => {
            const prop = props[key];
            const v = Object.prototype.hasOwnProperty.call(val, key) ? val[key] : undefined;
            result[prop.key] = transform(v, prop.typ, getProps, key, ref);
        });
        Object.getOwnPropertyNames(val).forEach(key => {
            if (!Object.prototype.hasOwnProperty.call(props, key)) {
                result[key] = transform(val[key], additional, getProps, key, ref);
            }
        });
        return result;
    }
    if (typ === "any")
        return val;
    if (typ === null) {
        if (val === null)
            return val;
        return invalidValue(typ, val, key, parent);
    }
    if (typ === false)
        return invalidValue(typ, val, key, parent);
    let ref = undefined;
    while (typeof typ === "object" && typ.ref !== undefined) {
        ref = typ.ref;
        typ = typeMap[typ.ref];
    }
    if (Array.isArray(typ))
        return transformEnum(typ, val);
    if (typeof typ === "object") {
        return typ.hasOwnProperty("unionMembers") ? transformUnion(typ.unionMembers, val)
            : typ.hasOwnProperty("arrayItems") ? transformArray(typ.arrayItems, val)
                : typ.hasOwnProperty("props") ? transformObject(getProps(typ), typ.additional, val)
                    : invalidValue(typ, val, key, parent);
    }
    // Numbers can be parsed by Date but shouldn't be.
    if (typ === Date && typeof val !== "number")
        return transformDate(val);
    return transformPrimitive(typ, val);
}
function cast(val, typ) {
    return transform(val, typ, jsonToJSProps);
}
function uncast(val, typ) {
    return transform(val, typ, jsToJSONProps);
}
function l(typ) {
    return { literal: typ };
}
function a(typ) {
    return { arrayItems: typ };
}
function u(...typs) {
    return { unionMembers: typs };
}
function o(props, additional) {
    return { props, additional };
}
function m(additional) {
    return { props: [], additional };
}
function r(name) {
    return { ref: name };
}
const typeMap = {
    "ControlUnit": o([
        { json: "devices", js: "devices", typ: a(r("Device")) },
        { json: "id", js: "id", typ: "" },
    ], "any"),
    "Device": o([
        { json: "capabilities", js: "capabilities", typ: a(r("Capability")) },
        { json: "id", js: "id", typ: "" },
    ], "any"),
    "Capability": o([
        { json: "id", js: "id", typ: "" },
        { json: "operations", js: "operations", typ: a(r("Function")) },
        { json: "parameters", js: "parameters", typ: r("Parameters") },
        { json: "type", js: "type", typ: r("CapabilityType") },
        { json: "value", js: "value", typ: "" },
    ], "any"),
    "Parameters": o([
        { json: "soundIds", js: "soundIds", typ: u(undefined, u(a(""), null)) },
        { json: "speed", js: "speed", typ: u(undefined, u(null, r("Speed"))) },
    ], "any"),
    "Speed": o([
        { json: "maximum", js: "maximum", typ: 0 },
        { json: "minimum", js: "minimum", typ: 0 },
    ], "any"),
    "DeviceInfo": o([
        { json: "device", js: "device", typ: r("Device") },
        { json: "lastSeen", js: "lastSeen", typ: 0 },
        { json: "online", js: "online", typ: true },
        { json: "state", js: "state", typ: u(undefined, r("StateObject")) },
    ], "any"),
    "StateObject": o([
        { json: "command", js: "command", typ: u(undefined, u(null, r("Command"))) },
        { json: "description", js: "description", typ: u(undefined, u(null, "")) },
        { json: "id", js: "id", typ: "" },
        { json: "ok", js: "ok", typ: true },
    ], "any"),
    "Command": o([
        { json: "function", js: "function", typ: r("Function") },
    ], "any"),
    "State": o([
        { json: "command", js: "command", typ: u(undefined, u(null, r("Command"))) },
        { json: "description", js: "description", typ: u(undefined, u(null, "")) },
        { json: "id", js: "id", typ: "" },
        { json: "ok", js: "ok", typ: true },
    ], "any"),
    "Acknowledgement": o([
        { json: "commandId", js: "commandId", typ: "" },
        { json: "deviceId", js: "deviceId", typ: "" },
        { json: "error", js: "error", typ: u(undefined, "") },
        { json: "ok", js: "ok", typ: true },
    ], false),
    "TrainState": o([
        { json: "direction", js: "direction", typ: u(undefined, r("Direction")) },
        { json: "speed", js: "speed", typ: 0 },
    ], "any"),
    "Event": o([
        { json: "source", js: "source", typ: "" },
        { json: "type", js: "type", typ: r("EventType") },
        { json: "value", js: "value", typ: "" },
    ], "any"),
    "TrainCommand": o([
        { json: "speed", js: "speed", typ: 0 },
    ], "any"),
    "Mp3Command": o([
        { json: "url", js: "url", typ: "" },
    ], "any"),
    "LightCommand": o([
        { json: "name", js: "name", typ: "" },
    ], "any"),
    "OtaCommand": o([
        { json: "url", js: "url", typ: "" },
    ], "any"),
    "Function": [
        "break",
        "move_backward",
        "move_forward",
        "off",
        "on",
        "play_id",
        "play_url",
        "stop_play",
        "turnout_pos1",
        "turnout_pos2",
        "update",
    ],
    "CapabilityType": [
        "detector",
        "light",
        "ota",
        "play_id",
        "play_url",
        "player",
        "stop_play",
        "switch",
        "train",
        "turnout",
    ],
    "Direction": [
        "backward",
        "forward",
        "stop",
    ],
    "EventType": [
        "train",
    ],
};
