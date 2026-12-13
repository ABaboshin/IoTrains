#pragma once

namespace iotrains_config::ai_board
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
// The AI driver uses a TLC59116 over I2C, so it has no TLC5940 GSCLK/BLANK pins.
inline constexpr int tlc5940_gsclk_gpio = -1;
inline constexpr int tlc5940_gsclk_channel = -1;
inline constexpr int tlc5940_blank_gpio = -1;
inline constexpr int tlc5940_sin_gpio = -1;
inline constexpr int tlc5940_sclk_gpio = -1;
inline constexpr int tlc5940_xlat_gpio = -1;
inline constexpr int tlc5940_vprg_gpio = -1;
inline constexpr int led_reset_gpio = 11;
inline constexpr int led_i2c_scl_gpio = 12;
inline constexpr int led_i2c_sda_gpio = 13;
}

namespace audio
{
inline constexpr int bclk_gpio = 33;
inline constexpr int lrclk_gpio = 34;
inline constexpr int data_out_gpio = 47;
inline constexpr int mute_gpio = 21;
}
}
