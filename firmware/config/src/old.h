#pragma once

namespace iotrains_config::old_board
{
namespace motor
{
inline constexpr int input_a_gpio = 17;
inline constexpr int input_b_gpio = 18;
inline constexpr int input_a_ledc_channel = 2;
inline constexpr int input_b_ledc_channel = 3;
}

namespace ledc
{
inline constexpr int tlc5940_gsclk_gpio = 11;
inline constexpr int tlc5940_gsclk_channel = 0;
inline constexpr int tlc5940_blank_gpio = 12;
inline constexpr int tlc5940_sin_gpio = 13;
inline constexpr int tlc5940_sclk_gpio = 14;
inline constexpr int tlc5940_xlat_gpio = 15;
inline constexpr int tlc5940_vprg_gpio = 16;
}

namespace audio
{
inline constexpr int piezo_gpio = 47;
inline constexpr int piezo_ledc_channel = 4;
}
}
