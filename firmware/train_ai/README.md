# AI-board train example

See the [MQTT train examples](../train_old/README.md) for configuration, wiring, and commands.

The built-in `sample` command plays the embedded `assets/seoul_metro.mp3` through
the AI board's I2S amplifier.

At startup the board waits five minutes, prints `ok`, turns the forward light on
for five minutes, and then turns it off before starting the train and network.
