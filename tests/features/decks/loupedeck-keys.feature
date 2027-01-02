Feature: ShowSteward's keys on a Loupedeck

  @core @decks/plugin-connects-and-goes @decks/keys-back-after-a-restart @decks/dial-and-chat-both-count @decks/dial-stops-at-the-lowest
  Scenario: My Loupedeck connects, counts on a dial beside chat, and comes back after a restart
    Given I have the counter "Deaths", which can't go below 0
    And the counter "Deaths" is at 12
    And mods can use "!deaths +"
    When the Loupedeck plugin starts, with "Deaths" on a dial
    Then the "Loupedeck" is connected, and its plugin's version is known
    When ModMina says "!deaths +" in chat
    And I turn the dial "Deaths" 1 click up less than a second later
    Then the counter "Deaths" is at 14
    When ShowSteward restarts
    Then my Loupedeck is told of:
      | kind    | name   | with  |
      | counter | Deaths | at 14 |
    When I turn the dial "Deaths" 20 clicks down
    Then the counter "Deaths" is at 0
    When the Loupedeck plugin stops
    Then the "Loupedeck" isn't connected, and its plugin's version is known

  @core @decks/loupedeck-offers-my-own-things
  Scenario: My Loupedeck is told of my own things
    Given OBS has the scenes:
      | scene  |
      | Gaming |
    And I have the command "!hype"
    And I have the counter "Deaths", which can't go below 0
    And I have the playlist "Chill"
    And "Chat" is in the layouts "Main" and "Be right back"
    When my Loupedeck asks what its keys can do
    Then my Loupedeck is told of:
      | kind     | name                           | with                        |
      | scene    | Gaming                         |                             |
      | command  | hype                           |                             |
      | counter  | Deaths                         | 0 as its lowest count       |
      | playlist | Chill                          |                             |
      | widget   | Chat                           | layouts Main, Be right back |
      | action   | Hide or show the whole overlay |                             |

  @by-hand @to-build @9p/install-plugin @9p/connects-by-itself @9p/keys-readable @9p/showsteward-closed
  Scenario: Installing the plugin in the Loupedeck software, and closing ShowSteward
    Given ShowSteward is running, and I have the plugin's file that came with it
    When I open the file, once with no plugin there and once over an older one
    Then the Loupedeck software has ShowSteward, with the chair icon and its actions under it, both times
    When I put any ShowSteward action on a key and press it
    Then it works within a few seconds, with nothing to paste, type or approve
    And the Loupedeck row on Decks says "Connected", with the plugin's version
    When I put actions with short and long names on keys
    Then every name fits, and only long ones are smaller or cut with "…"
    And nothing covers an icon
    When I quit ShowSteward from the tray, and later start it again
    Then every key said "ShowSteward not running" within a few seconds
    And they all come back by themselves

  @by-hand @to-build @9p/keys-and-scenes @9p/pause-alerts-lights @9p/mic-key @9p/ad-asks-again @9p/replay-and-clip
  Scenario: Scenes, alerts, my mic, an ad and a clip from my Loupedeck while I am live
    Given I am live, my second account has followed me and its alert has played, the first of two "Switch scene" keys says "Showing", and "Mute or unmute mic: the first mic" says "Live"
    When I press the other scene's key
    Then OBS switches to it, and "Showing" moves to that key
    And the action list has a key for each of my scenes, commands and counters, under ShowSteward's groups
    When I press "Pause or resume alerts" twice, and then pause alerts on the dashboard
    Then the key lit with a pink edge as alerts paused, and went dark as they played again
    And it lights again within a second of the dashboard
    When I press "Mute or unmute mic: the first mic"
    Then my mic is muted in OBS, and the key says "Muted"
    When I press "Run a 30 second ad" once and wait, and then twice quickly
    Then it said "Press again to confirm" after the first press, and went back after 4 seconds with no ad
    And the ad runs after the two quick ones
    When I press "Pause or resume alerts" again, then "Replay the last alert" and then "Make a clip"
    Then alerts play again, and that alert plays again in OBS
    And the clip is among my clips on Twitch

  @by-hand @to-build @9p/music-keys-and-dial @9p/hold-lowers-music @9p/counter-dial-and-key @74/loupedeck-overlay-keys
  Scenario: Music, a counter and the overlay on my Loupedeck
    Given music is playing, and the stream volume and Deaths are on dials
    When I press "Next track", turn the volume's dial and press it
    Then the "Play or pause" key showed the new track's title
    And the dial showed the stream volume as a percentage as it changed
    And the music is paused
    When I play it again and press "Hold to lower music", press it again, press it once more and close the Loupedeck software
    Then its key was lit and the music quieter after each first press
    And the music came back up after the second press, and when the software closed
    When I open the software again, turn Deaths one click each way and press "Add to a counter: Deaths"
    Then the key showed the count in large numbers each time
    And the overlay and the Counters page followed
    When I press the switch for my Chat widget, and then the one for the whole overlay
    Then Chat's says "Hidden" as Chat goes from the stream
    And the whole overlay's lights and says "Overlay hidden"

  @by-hand @to-build @9p/panic-key @decks/loupedeck-while-not-live
  Scenario: Panic, an ad and a clip on my Loupedeck while I am not live
    Given I am not live, my second account has followed me and its alert has played, and keys for panic, its undo, an ad, a replay and a clip are on my Loupedeck
    When I press "Run a 30 second ad" twice quickly, then "Replay the last alert" and then "Make a clip"
    Then the ad's key and the clip's key show why they can't
    And the alert plays again in OBS
    When I press "Set off the panic button", wait 5 seconds, and press it 3 times quickly
    Then the press before the wait, and the first one after it, only asked for a second press
    And the next one turned the key red with "Panic on", and the last one changed nothing
    And the key for "Undo the panic button" said "Panic is on"
    When I press "Undo the panic button"
    Then everything is put back
