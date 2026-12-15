"""Source of the generated driver board: parts, nets, schematic and PCB placement.

The MCU board is no longer generated: it is edited by hand in KiCad, and regenerating it would overwrite that work.
pins map a pin name or number to a net; None marks an intentional no-connect.
sch = (x, y) on the sheet, pcb = (x, y, rotation) relative to the board's top-left corner.
"""

R0402 = "Resistor_SMD:R_0402_1005Metric"
R0603 = "Resistor_SMD:R_0603_1608Metric"
C0402 = "Capacitor_SMD:C_0402_1005Metric"
C0805 = "Capacitor_SMD:C_0805_2012Metric"
S2B = "LIB_S2B-ZR_LF__SN_:S2BZRLFSN"
SM10B = "LIB_SM10B-SRSS-TB_LF__SN_:SM10B-SRSS-TB"

# pins 3..8 are ESP32 IO11..IO16 on the MCU board; 6..8 are spare
LINK = {"1": "GND", "2": "+3V3", "3": "LED_RST", "4": "SCL", "5": "SDA", "6": None, "7": None, "8": None,
        "9": "MOT_A", "10": "MOT_B"}


def part(ref, sym, value, fp, lcsc, pins, sch, pcb=None):
    return dict(ref=ref, sym=sym, value=value, fp=fp, lcsc=lcsc, pins=pins, sch=sch, pcb=pcb)


def res(ref, value, lcsc, a, b, sch, pcb, fp=R0402):
    return part(ref, "Device:R", value, fp, lcsc, {"1": a, "2": b}, sch, pcb)


def cap(ref, value, lcsc, a, b, sch, pcb, fp=C0402):
    return part(ref, "Device:C", value, fp, lcsc, {"1": a, "2": b}, sch, pcb)


def conn2(ref, a, b, sch, pcb):
    # value is the part name: identical parts need identical values to form one BOM line
    return part(ref, "Connector_Generic:Conn_01x02", "S2B-ZR", S2B, "C157930", {"1": a, "2": b}, sch, pcb)


def flag(n, net, sch):
    return part(f"#FLG0{n}", "power:PWR_FLAG", "PWR_FLAG", "", "", {"1": net}, sch)


def hole(ref, sch, pcb):
    return dict(part(ref, "Mechanical:MountingHole", "MountingHole", "MountingHole:MountingHole_2.1mm", "", {}, sch, pcb),
                bom=False)


TLC_PINS = {"VCC": "+3V3", "GND": "GND", "SDA": "SDA", "SCL": "SCL", "~{RESET}": "LED_RST", "REXT": "REXT",
            "A0": "GND", "A1": "GND", "A2": "GND", "A3": "GND"}
TLC_PINS.update({f"OUT{n}": f"LED{n}" for n in range(8)})
TLC_PINS.update({f"OUT{n}": None for n in range(8, 16)})


def led_bus():
    """LED0..7 from U3 to J4: top-layer stub to a via, bottom layer down the left edge, via next to the J4 pad."""
    tracks, vias = [], []
    for k, dy in enumerate((-0.975, -0.325, 0.325, 0.975, 2.275, 2.925, 3.575, 4.225)):
        net, pin_y, x, pad_x = f"/LED{k}", 14.5 + dy, 0.7 + 0.6 * k, 8.0 + k
        row = 33.2 if k == 0 else 32.95 - 0.35 * k
        tracks.append((net, 0.2, [(6.14, pin_y), (x, pin_y)]))
        tracks.append((net, 0.2, [(x, pin_y), (x, row), (pad_x, row), (pad_x, 33.2)], "B"))
        tracks.append((net, 0.2, [(pad_x, 33.2), (pad_x, 34.76)]))
        vias += [(net, x, pin_y), (net, pad_x, 33.2)]
    return tracks, vias


LED_TRACKS, LED_VIAS = led_bus()

DRIVER = dict(
    name="driver",
    title="IoTrains driver board (12V in, 3.3V buck, motor driver, LED driver)",
    size=(23.0, 40.0),
    keepouts=[],
    classes={"Power": (0.35, ["GND", "+3V3", "/VM", "/SW"]),
             "Motor": (0.6, ["/AC1", "/AC2", "/MOTOR_A", "/MOTOR_B"])},
    parts=[
        # bottom edge, left to right: 12V, LED, MOTOR (bodies about 0.25 mm apart)
        conn2("J1", "AC1", "AC2", (40.64, 60.96), (1.8, 35.0, 0)),  # 12V
        part("D1", "Diode_Bridge:ABS2", "ABS210", "Diode_SMD:Diode_Bridge_Diotec_ABS", "C84159",
             {"1": "VM", "2": "GND", "3": "AC1", "4": "AC2"}, (71.12, 60.96), (3.65, 28.0, 270)),
        cap("C1", "10uF 25V", "C15850", "VM", "GND", (96.52, 60.96), (7.7, 25.0, 90), C0805),
        part("U1", "iotrains:TPS629210DRLR", "TPS629210DRLR", "Package_TO_SOT_SMD:SOT-583-8", "C5219301",
             {"FB/VSET": "VSET", "PG": None, "VOS": "+3V3", "SW": "SW", "GND": "GND", "VIN": "VM", "EN": "VM",
              "MODE/S-CONF": "SCONF"}, (139.7, 60.96), (10.1, 25.5, 180)),
        part("L1", "Device:L", "2.2uH", "Inductor_SMD:L_1210_3225Metric", "C6021483",
             {"1": "SW", "2": "+3V3"}, (180.34, 60.96), (11.1, 22.4, 180)),
        cap("C3", "22uF", "C45783", "+3V3", "GND", (193.04, 60.96), (7.0, 22.2, 180), C0805),
        res("R1", "249k", "C22918", "GND", "VSET", (205.74, 60.96), (11.6, 28.0, 180), R0603),
        res("R2", "52.3k", "C23198", "SCONF", "GND", (218.44, 60.96), (8.6, 28.0, 180), R0603),
        part("U2", "iotrains:BDR6133", "BDR6133", "iotrains:SOIC-8-1EP_3.9x4.9mm_P1.27mm_EP2.41x3.3mm_ThermalVias",
             "C2687793",
             {"GND": "GND", "VCC": "+3V3", "VM": "VM", "OUTA": "MOTOR_A", "OUTB": "MOTOR_B", "INA": "MOT_A",
              "INB": "MOT_B"}, (71.12, 127.0), (18.3, 28.5, 0)),
        cap("C2", "10uF 25V", "C15850", "VM", "GND", (101.6, 127.0), (13.5, 30.6, 270), C0805),
        cap("C4", "100nF", "C1525", "+3V3", "GND", (119.38, 127.0), (13.5, 26.4, 180)),
        res("R3", "100k", "C25741", "MOT_A", "GND", (134.62, 127.0), (20.4, 24.2, 90)),
        res("R4", "100k", "C25741", "MOT_B", "GND", (147.32, 127.0), (21.8, 24.2, 90)),
        conn2("J2", "MOTOR_A", "MOTOR_B", (175.26, 127.0), (19.7, 35.0, 0)),  # MOTOR
        part("U3", "iotrains:TLC59116", "TLC59116IPWR", "Package_SO:TSSOP-28_4.4x9.7mm_P0.65mm", "C131194",
             TLC_PINS, (254.0, 124.46), (9.0, 14.5, 0)),
        res("R5", "1.5k", "C25867", "GND", "REXT", (167.64, 177.8), (4.0, 10.3, 0)),
        res("R6", "4.7k", "C25900", "SDA", "+3V3", (180.34, 177.8), (15.4, 10.9, 0)),
        res("R7", "4.7k", "C25900", "SCL", "+3V3", (193.04, 177.8), (15.4, 12.0, 0)),
        res("R8", "10k", "C25744", "LED_RST", "+3V3", (205.74, 177.8), (15.4, 13.1, 0)),
        cap("C5", "100nF", "C1525", "+3V3", "GND", (218.44, 177.8), (13.9, 9.6, 0)),
        part("J3", "Connector_Generic:Conn_01x10", "SM10B-SRSS-TB", SM10B, "C160409", LINK,  # LINK
             (330.2, 60.96), (14.5, 4.9, 180)),
        part("J4", "Connector_Generic:Conn_01x10", "SM10B-SRSS-TB", SM10B, "C160409",  # LED
             {"1": "VM", "10": "VM", **{str(n + 2): f"LED{n}" for n in range(8)}}, (330.2, 124.46), (5.5, 35.1, 0)),
        conn2("J5", "GND", "+3V3", (330.2, 162.56), (18.2, 5.0, 180)),  # 3V3
        flag(1, "VM", (40.64, 180.34)),
        flag(2, "+3V3", (53.34, 180.34)),
        flag(3, "GND", (66.04, 180.34)),
        hole("H1", (125.73, 227.33), (19.375, 15.375, 0)),  # position chosen by hand in KiCad
    ],
    notes=[
        (35, 40, "12V DC in, either polarity -> bridge -> VM (about 10 V). Absolute max input 16 V."),
        (120, 35, "TPS629210: VSET 249k = 3.3 V, S-CONF 52.3k = 2.5 MHz forced PWM, output discharge off"),
        (35, 105, "BDR6133: INA/INB from ESP32 (100k pull-downs keep the motor off during boot)"),
        (150, 160, "TLC59116: I2C address 0x60. Default current = 1.26 V / R5 x 15 = 12.5 mA per channel (IREF register lowers it)."),
        (150, 165, "Outputs are off after power-up. RESET is pulled high; the MCU may drive it low to reset the chip."),
        (300, 100, "LED: 1 and 10 = LED anodes (VM), 2..9 = OUT0..OUT7 (current sinks)"),
        (300, 40, "LINK: 1:1 cable to the MCU board. 3 = reset (IO11), 4 = SCL (IO12), 5 = SDA (IO13), 6..8 spare"),
        (300, 150, "3V3: 1 GND, 2 +3V3. Only for powering the boards without 12 V."),
    ],
    silk=[
        (19.0, 11.2, "IoTrains"), (19.0, 13.0, "DRV"),
        (2.55, 37.5, "12V"), (20.45, 37.5, "MOTOR"),
        (11.5, 37.8, "LED"), (7.0, 36.0, "+"), (16.0, 36.0, "+"), (8.3, 36.0, "0"), (14.7, 36.0, "7"),
        (8.5, 2.5, "LINK"), (13.0, 2.5, "1"), (4.0, 2.5, "10"),
        (17.45, 1.3, "3V3"), (18.3, 3.0, "G"), (16.6, 3.0, "+"),
    ],
    # keep autorouted tracks and vias off the bottom layer under the buck converter
    route_keepouts=[(5.4, 20.9, 13.3, 29.0)],
    # hand-routed and locked so the autorouter keeps them: (net, width, points[, "B" for the bottom layer])
    tracks=[
        ("/VM", 0.5, [(5.65, 25.03), (6.5, 25.95), (7.7, 25.95)]),
        ("/VM", 0.3, [(7.7, 25.95), (8.2, 25.75), (9.36, 25.75), (9.36, 25.25)]),
        ("GND", 0.3, [(9.36, 24.75), (8.7, 24.75), (8.2, 24.25), (7.7, 24.05)]),
        ("/SW", 0.3, [(10.84, 24.75), (11.7, 24.75), (12.5, 23.95), (12.5, 22.4)]),
        ("+3V3", 0.2, [(10.84, 25.25), (10.1, 25.25), (10.1, 23.4)]),
        ("+3V3", 0.5, [(9.7, 22.4), (7.95, 22.2)]),
        ("/SCONF", 0.2, [(9.36, 26.25), (9.36, 27.6), (9.38, 28.0)]),
        ("/VSET", 0.2, [(10.84, 26.25), (10.84, 27.6), (10.82, 28.0)]),
    ] + LED_TRACKS,
    vias=LED_VIAS,
)

BOARDS = {"driver": DRIVER}
