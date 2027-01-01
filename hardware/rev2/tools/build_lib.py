"""Collect the non-stock symbols and footprints into ai/hardware/lib."""
from pathlib import Path

from sexp import Q, dump, find, find_all, parse

ROOT = Path(__file__).resolve().parents[1]
REPO = ROOT.parents[1]
LIB = ROOT / "lib"
KICAD_FP = Path(r"C:\Program Files\KiCad\10.0\share\kicad\footprints")

SYMBOLS = [
    (REPO / "hardware/esp32/esp32.kicad_sch", "ESP32-S3-MINI-1-N8:ESP32-S3-MINI-1-N8"),
    (REPO / "hardware/tps6292/tps6292.kicad_sch", "RP2040-Decoder_Additional_Symbols:BDR6133"),
    (REPO / "hardware/tps6292/tps6292.kicad_sch", "TPS629210DRLR:TPS629210DRLR"),
]

FOOTPRINTS = [
    REPO / "hardware/esp32v2/Symbols/XCVR_ESP32-S3-MINI-1-N8.kicad_mod",
    REPO / "hardware/esp32v2/footprints/Library.pretty/SOIC-8-1EP_3.9x4.9mm_P1.27mm_EP2.41x3.3mm_ThermalVias.kicad_mod",
    KICAD_FP / "Button_Switch_SMD.pretty/SW_SPST_TS-1088-xR020.kicad_mod",
]

# TLC59116 in TSSOP-28 (PW), pin numbers from the TI datasheet SLDS157E: (number, name, type, x, y, angle)
TLC59116 = (
    [("27", "SDA", "bidirectional", -12.7, 20.32, 0), ("26", "SCL", "input", -12.7, 17.78, 0),
     ("25", "~{RESET}", "input", -12.7, 15.24, 0), ("2", "A0", "input", -12.7, 7.62, 0),
     ("3", "A1", "input", -12.7, 5.08, 0), ("4", "A2", "input", -12.7, 2.54, 0), ("5", "A3", "input", -12.7, 0, 0),
     ("1", "REXT", "passive", -12.7, -7.62, 0), ("28", "VCC", "power_in", 0, 25.4, 270),
     ("10", "GND", "power_in", 0, -22.86, 90), ("19", "GND", "passive", 0, -22.86, 90),
     ("24", "GND", "passive", 0, -22.86, 90)]
    + [(str(n), f"OUT{i}", "open_collector", 12.7, 20.32 - 2.54 * i, 180)
       for i, n in enumerate([6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18, 20, 21, 22, 23])]
)


def box_symbol(name, pins, footprint, datasheet):
    font = ["effects", ["font", ["size", "1.27", "1.27"]]]
    xs = [p[3] for p in pins if p[5] in (0, 180)]
    ys = [p[4] for p in pins if p[5] in (90, 270)]
    left, right, top, bottom = min(xs) + 2.54, max(xs) - 2.54, max(ys) - 2.54, min(ys) + 2.54
    props = [("Reference", "U", left, top + 1.27, False), ("Value", name, left, bottom - 1.27, False),
             ("Footprint", footprint, 0, 0, True), ("Datasheet", datasheet, 0, 0, True)]
    return [
        "symbol", Q(name), ["exclude_from_sim", "no"], ["in_bom", "yes"], ["on_board", "yes"],
        *[["property", Q(k), Q(v), ["at", f"{x:g}", f"{y:g}", "0"], font + ([["hide", "yes"]] if hide else [])]
          for k, v, x, y, hide in props],
        ["symbol", Q(f"{name}_0_1"),
         ["rectangle", ["start", f"{left:g}", f"{top:g}"], ["end", f"{right:g}", f"{bottom:g}"],
          ["stroke", ["width", "0.254"], ["type", "default"]], ["fill", ["type", "background"]]]],
        ["symbol", Q(f"{name}_1_1"),
         *[["pin", kind, "line", ["at", f"{x:g}", f"{y:g}", str(angle)], ["length", "2.54"],
            ["name", Q(pin_name), font], ["number", Q(number), font]]
           for number, pin_name, kind, x, y, angle in pins]],
    ]


def main():
    (LIB / "iotrains.pretty").mkdir(parents=True, exist_ok=True)
    out = ["kicad_symbol_lib", ["version", "20251024"], ["generator", Q("iotrains")], ["generator_version", Q("10.0")]]
    cache = {}
    for sch, lib_id in SYMBOLS:
        if sch not in cache:
            cache[sch] = find(parse(sch.read_text(encoding="utf-8")), "lib_symbols")
        sym = next(s for s in find_all(cache[sch], "symbol") if s[1] == lib_id)
        sym[1] = Q(lib_id.split(":")[1])
        out.append(sym)
    out.append(box_symbol("TLC59116", TLC59116, "Package_SO:TSSOP-28_4.4x9.7mm_P0.65mm",
                          "https://www.ti.com/lit/ds/symlink/tlc59116.pdf"))
    (LIB / "iotrains.kicad_sym").write_text(dump(out) + "\n", encoding="utf-8")
    for fp in FOOTPRINTS:
        text = fp.read_text(encoding="utf-8")
        if "ThermalVias" in fp.name:
            text = text.replace("(drill 0.2)", "(drill 0.3)")  # JLCPCB 2-layer minimum
        (LIB / "iotrains.pretty" / fp.name).write_text(text, encoding="utf-8")


if __name__ == "__main__":
    main()
