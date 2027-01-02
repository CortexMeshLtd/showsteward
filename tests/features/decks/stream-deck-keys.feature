Feature: ShowSteward's keys on a Stream Deck

  @core @9s/connects-by-itself @9s/showsteward-closed @decks/after-a-crash
  Scenario: My Stream Deck connects by itself, and its keys come back after ShowSteward is closed or crashes
    Given the counter "Deaths" is at 12
    And my Stream Deck has the keys:
      | key                    |
      | Pause or resume alerts |
      | Add 1 to Deaths        |
    When my Stream Deck looks for ShowSteward
    Then the Stream Deck plugin says "Connected to ShowSteward."
    And the "Stream Deck" is connected, and its plugin's version is known
    When I close ShowSteward
    Then on my Stream Deck, "every key" has "an amber dot"
    And the Stream Deck plugin says "ShowSteward isn't running on this PC. The keys will come back when it starts."
    When I start ShowSteward
    Then on my Stream Deck, "Add 1 to Deaths" says "12"
    When I press "Add 1 to Deaths" on my Stream Deck
    Then the counter "Deaths" is at 13
    When ShowSteward crashes
    Then on my Stream Deck, "every key" has "an amber dot"
    And the Stream Deck plugin says "ShowSteward isn't running on this PC. The keys will come back when it starts."

  @core @decks/plugin-of-another-version
  Scenario Outline: The plugin and ShowSteward don't go together
    Given "<older>" is too old for the other
    When my Stream Deck looks for ShowSteward
    Then the Stream Deck plugin says "<words>"

    Examples:
      | older       | words                                                                  |
      | plugin      | Update the plugin: this one is too old for the ShowSteward on this PC. |
      | ShowSteward | Update ShowSteward: the one on this PC is too old for this plugin.     |

  @core @9s/pause-alerts-lights @9s/switch-scene-key @decks/scene-key-goes-out
  Scenario: Keys that show how things are: alerts, and the scene on air
    Given my Stream Deck has the keys:
      | key                    |
      | Pause or resume alerts |
      | Switch scene: Gaming   |
    And alerts are playing
    And the scene on air is "BRB"
    When I press "Pause or resume alerts" on my Stream Deck
    Then alerts are paused
    And on my Stream Deck, "Pause or resume alerts" is "lit"
    When I press "Pause or resume alerts" on my Stream Deck
    Then alerts are playing
    And on my Stream Deck, "Pause or resume alerts" is "plain"
    When I pause alerts on the dashboard
    Then on my Stream Deck, "Pause or resume alerts" is "lit"
    When I press "Switch scene: Gaming" on my Stream Deck
    Then the scene on air is "Gaming"
    And on my Stream Deck, "Switch scene: Gaming" is "lit"
    And on my Stream Deck, "Switch scene: Gaming" has "the title Gaming"
    When I switch to the scene "BRB"
    Then on my Stream Deck, "Switch scene: Gaming" is "plain"

  @core @9s/counter-key @9s/slow-mode-and-mic @decks/mic-key-with-none-chosen
  Scenario: Keys for a counter, slow mode and the mic
    Given my Stream Deck has the keys:
      | key                   | with                 |
      | Add 1 to Deaths       |                      |
      | Slow mode: 10 seconds |                      |
      | Mute or unmute mic    | no microphone chosen |
    And the counter "Deaths" is at 12
    And OBS has the sources:
      | source | kind       |
      | Mic    | microphone |
      | Spare  | microphone |
    When I press "Add 1 to Deaths" on my Stream Deck
    Then on my Stream Deck, "Add 1 to Deaths" says "13"
    And on my Stream Deck, "Add 1 to Deaths" has "the title Deaths"
    When I set the counter "Deaths" to 20
    Then on my Stream Deck, "Add 1 to Deaths" says "20"
    When I press "Slow mode: 10 seconds" on my Stream Deck
    Then in my chat, "Slow mode" is on
    And on my Stream Deck, "Slow mode: 10 seconds" is "lit"
    And on my Stream Deck, "Slow mode: 10 seconds" says "10s"
    When I press "Slow mode: 10 seconds" on my Stream Deck
    Then in my chat, "Slow mode" is off
    And on my Stream Deck, "Slow mode: 10 seconds" is "plain"
    When the source "Mic" is muted in OBS
    Then on my Stream Deck, "Mute or unmute mic" is "lit"

  @core @decks/stream-deck-key-follows-a-new-name
  Scenario: A key says the new name of what it is for
    Given I have the playlist "Chill"
    And my Stream Deck has the keys:
      | key                    |
      | Play a playlist: Chill |
    Then on my Stream Deck, "Play a playlist: Chill" has "the title Chill"
    When I rename the playlist "Chill" to "Evenings"
    And 1 minute passes
    Then on my Stream Deck, "Play a playlist: Chill" has "the title Evenings"

  @core @9s/ad-asks-again @decks/refused-key-says-why
  Scenario: An ad asks for a second press, and a key that can't do its job says why
    Given my Stream Deck has the keys:
      | key         |
      | Run an ad   |
      | Make a clip |
    And I am live
    When I press "Run an ad" on my Stream Deck
    Then on my Stream Deck, "Run an ad" is "amber"
    And on my Stream Deck, "Run an ad" says "Press again"
    When 3 seconds pass
    Then no ad runs
    And on my Stream Deck, "Run an ad" is "plain"
    When I press "Run an ad" on my Stream Deck 2 times
    Then an ad runs
    When my stream ends
    And I press "Run an ad" on my Stream Deck 2 times
    Then on my Stream Deck, "Run an ad" has "the warning triangle"
    And the Stream Deck plugin says "Last press: Twitch only runs ads while you are live."
    When I press "Make a clip" on my Stream Deck
    Then on my Stream Deck, "Make a clip" has "the warning triangle"
    And the Stream Deck plugin says "Last press: Clips work only while the stream is live."

  @core @9s/volume-dial @decks/dial-pressed-again
  Scenario: The music on a dial, from silent to full
    Given my Stream Deck has the keys:
      | key           | with   |
      | Stream volume | a dial |
    And the music is at 50
    When I turn the dial "Stream volume" 5 clicks up
    Then the music is at 60
    And on my Stream Deck, "Stream volume" says "60%"
    When I press the dial "Stream volume"
    Then viewers hear nothing
    And on my Stream Deck, "Stream volume" says "Muted"
    When I press the dial "Stream volume"
    Then the music is at 60
    When I turn the dial "Stream volume" 25 clicks up
    Then the music is at 100
    And on my Stream Deck, "Stream volume" says "100%"
    When I turn the dial "Stream volume" 55 clicks down
    Then the music is at 0
    And on my Stream Deck, "Stream volume" says "Muted"

  @core @9s/hold-lowers-music
  Scenario: Holding "Hold to lower music"
    Given my Stream Deck has the keys:
      | key                 |
      | Hold to lower music |
    And "Lower it by" is set to "60%"
    And the music is at 50
    When I hold down "Hold to lower music" on my Stream Deck
    Then the music is at 20
    When I let go of "Hold to lower music" on my Stream Deck
    Then the music is at 50
    When I hold down "Hold to lower music" on my Stream Deck
    Then the music is at 20
    When I go to another page of my Stream Deck
    Then the music is at 50

  @core @9s/panic-key @decks/undo-panic-key @decks/what-a-widget-key-sends
  Scenario: Keys for a widget and for panic, which has to be held
    Given my Stream Deck has the keys:
      | key                      |
      | Hide Chat for 30 seconds |
      | Set off the panic button |
      | Undo the panic button    |
    And my overlay is open in OBS
    When I press "Hide Chat for 30 seconds" on my Stream Deck
    Then on stream, "Chat" isn't showing
    When 30 seconds pass
    Then on stream, "Chat" is showing
    When I press "Set off the panic button" on my Stream Deck
    Then panic is off
    And on my Stream Deck, "Set off the panic button" is "plain"
    When I hold down "Set off the panic button" on my Stream Deck
    And 1 second passes
    Then panic is on
    And on my Stream Deck, "Set off the panic button" is "lit"
    When I press "Undo the panic button" on my Stream Deck
    Then panic is off
    And everything panic changed is put back

  @by-hand @to-build @9s/install-plugin @74/real-stream-deck @9s/replay-and-clip @decks/stream-deck-in-the-hand @decks/real-stream-deck-row
  Scenario: A real Stream Deck +, from installing the plugin to using it while I am live
    Given I am live, music is playing, my second account has followed me and its alert has played, and I have the plugin's file that came with ShowSteward
    When I open the file
    Then the Stream Deck app has a ShowSteward group, with the chair icon
    And its actions are named as in ShowSteward, each with its own white icon
    When I drag "Show or hide a widget" onto a key, choose Chat in "Every layout that has it" from the widgets its pane lists, and press the key twice
    Then the key goes dark as Chat goes from the stream, and lights as it comes back
    And Decks names the Stream Deck I have, and counts the key among the buttons showing
    When I press "Open Stream Deck" on the Decks page
    Then the Stream Deck app comes to the front
    When I press "Replay the last alert", and then "Make a clip"
    Then the alert plays again in OBS
    And the clip is among my clips on Twitch
    When I press keys for alerts and a scene, hold "Hold to lower music" and turn the stream volume
    Then lit keys are pink with a pink edge
    And the strip shows an icon, the volume and a bar that move as I turn
    And the music gets quieter only while I hold the key
