from os.path import join

from SCons.Script import COMMAND_LINE_TARGETS

Import("env")

if "upload_all" in COMMAND_LINE_TARGETS:
    if set(COMMAND_LINE_TARGETS) & {"buildfs", "uploadfs", "uploadfsota", "nobuild"}:
        raise RuntimeError("upload_all cannot be combined with filesystem-only or nobuild targets")
    if env.subst("$UPLOAD_PROTOCOL") != "esptool" or "$ESP32_APP_OFFSET" not in env["UPLOADCMD"]:
        raise RuntimeError("upload_all requires a serial esptool upload")

    filesystem = env.DataToBin(
        join("$BUILD_DIR", "${ESP32_FS_IMAGE_NAME}"), "$PROJECT_DATA_DIR"
    )
    env.NoCache(filesystem)
    env.AlwaysBuild(filesystem)
    env.Depends("upload", filesystem)
    env.Append(UPLOADERFLAGS=["$FS_START", env.subst(join("$BUILD_DIR", "${ESP32_FS_IMAGE_NAME}.bin"))])

env.AddCustomTarget(
    name="upload_all",
    dependencies=["upload"],
    actions=None,
    title="Upload firmware and filesystem",
    description="Build and upload the firmware and filesystem in one serial flash operation",
)
