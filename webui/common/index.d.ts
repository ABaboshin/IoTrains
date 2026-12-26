export interface ControlUnit {
    devices: Device[];
    id: string;
    [property: string]: any;
}
export interface Device {
    capabilities: Capability[];
    category?: DeviceCategory | null;
    id: string;
    [property: string]: any;
}
export interface Capability {
    id: string;
    operations: Function[];
    parameters: Parameters;
    type: CapabilityType;
    value: string;
    [property: string]: any;
}
export declare enum Function {
    Break = "break",
    DeleteFile = "delete_file",
    GetFile = "get_file",
    MoveBackward = "move_backward",
    MoveForward = "move_forward",
    Off = "off",
    On = "on",
    PlayID = "play_id",
    PlayURL = "play_url",
    SaveFile = "save_file",
    StopPlay = "stop_play",
    TurnoutPos1 = "turnout_pos1",
    TurnoutPos2 = "turnout_pos2",
    Update = "update"
}
export interface Parameters {
    maximumSize?: number | null;
    soundIds?: string[] | null;
    speed?: null | Speed;
    transport?: null | string;
    [property: string]: any;
}
export interface Speed {
    maximum: number;
    minimum: number;
    [property: string]: any;
}
export declare enum CapabilityType {
    Detector = "detector",
    Light = "light",
    Ota = "ota",
    PlayID = "play_id",
    PlayURL = "play_url",
    Player = "player",
    StopPlay = "stop_play",
    Switch = "switch",
    Train = "train",
    Turnout = "turnout"
}
export declare enum DeviceCategory {
    Station = "station",
    Train = "train",
    Turnout = "turnout"
}
export interface DeviceInfo {
    device: Device;
    lastSeen: number;
    online: boolean;
    state?: StateObject;
    [property: string]: any;
}
export interface StateObject {
    command?: null | Command;
    description?: null | string;
    id: string;
    ok: boolean;
    [property: string]: any;
}
export interface Command {
    function: Function;
    [property: string]: any;
}
export interface State {
    command?: null | Command;
    description?: null | string;
    id: string;
    ok: boolean;
    [property: string]: any;
}
export interface Acknowledgement {
    commandId: string;
    deviceId: string;
    error?: string;
    ok: boolean;
}
export interface TrainState extends State {
    direction?: Direction;
    speed: number;
    [property: string]: any;
}
export declare enum Direction {
    Backward = "backward",
    Forward = "forward",
    Stop = "stop"
}
export interface Event {
    source: string;
    type: EventType;
    value: string;
    [property: string]: any;
}
export declare enum EventType {
    Train = "train"
}
export interface TrainCommand extends Command {
    speed: number;
    [property: string]: any;
}
export interface Mp3Command extends Command {
    url: string;
    [property: string]: any;
}
export interface FileCommand extends Command {
    name: string;
    url?: string;
    [property: string]: any;
}
export interface LightCommand extends Command {
    name: string;
    [property: string]: any;
}
export interface OtaCommand extends Command {
    url: string;
    [property: string]: any;
}
export declare class Convert {
    static toFunction(json: string): Function;
    static functionToJson(value: Function): string;
    static toCapabilityType(json: string): CapabilityType;
    static capabilityTypeToJson(value: CapabilityType): string;
    static toDeviceCategory(json: string): DeviceCategory;
    static deviceCategoryToJson(value: DeviceCategory): string;
    static toControlUnit(json: string): ControlUnit;
    static controlUnitToJson(value: ControlUnit): string;
    static toDeviceInfo(json: string): DeviceInfo;
    static deviceInfoToJson(value: DeviceInfo): string;
    static toState(json: string): State;
    static stateToJson(value: State): string;
    static toAcknowledgement(json: string): Acknowledgement;
    static acknowledgementToJson(value: Acknowledgement): string;
    static toTrainState(json: string): TrainState;
    static trainStateToJson(value: TrainState): string;
    static toEventType(json: string): EventType;
    static eventTypeToJson(value: EventType): string;
    static toEvent(json: string): Event;
    static eventToJson(value: Event): string;
    static toTrainCommand(json: string): TrainCommand;
    static trainCommandToJson(value: TrainCommand): string;
    static toMp3Command(json: string): Mp3Command;
    static mp3CommandToJson(value: Mp3Command): string;
    static toFileCommand(json: string): FileCommand;
    static fileCommandToJson(value: FileCommand): string;
    static toLightCommand(json: string): LightCommand;
    static lightCommandToJson(value: LightCommand): string;
    static toOtaCommand(json: string): OtaCommand;
    static otaCommandToJson(value: OtaCommand): string;
}
