Feature: Pressing a hotkey

  # Telling a held key from presses, and letting my hotkeys go while I set one, is the window process's work
  # (apps/desktop/src/hotkeys/host.ts), so that runs beside the Core here. It needs no Electron: the keys are its recording registrar's.
  @core @9m/pause-from-another-program @decks/a-held-hotkey @decks/hotkeys-wait-while-setting @decks/hotkeys-come-back-after-a-minute
  Scenario: Pausing alerts with a hotkey: pressed, held down, and while I set another one
    Given alerts are playing
    When I use the hotkey "Ctrl + Alt + P"
    Then alerts are paused
    When I use the hotkey "Ctrl + Alt + P"
    Then alerts are playing
    When I hold the hotkey "Ctrl + Alt + P" for 2 seconds
    Then alerts were paused 2 times
    And alerts are paused
    When I start setting the keys for "Replay the last alert"
    And I use the hotkey "Ctrl + Alt + P"
    Then alerts are paused
    When I start setting the keys for "Replay the last alert"
    And 1 minute passes, with no key pressed
    And I use the hotkey "Ctrl + Alt + P"
    Then alerts are playing

  # Repeating a held volume key is the window process's work too (apps/desktop/src/hotkeys/host.ts).
  @core @9m/media-keys-switch @decks/media-skip-button @decks/held-volume-keys
  Scenario: The music from my keyboard: the volume held down, and the media buttons
    Given "Use the media buttons on my headphones and keyboard" is on
    And viewers can hear "Night Drive"
    And up next are:
      | song         |
      | Rainy Window |
    And the music is at 20
    When I hold the hotkey "Ctrl + Alt + ↑" for 1 second
    Then the music has gone "up" more than once
    When I hold the hotkey "Ctrl + Alt + ↓" for 1 second
    Then the music has gone "down" more than once
    When I press the media button "Play or pause"
    Then the music is paused
    When I press the media button "Play or pause"
    And I press the media button "Next track"
    Then viewers can hear "Rainy Window"
    When I turn off "Use the media buttons on my headphones and keyboard"
    And I press the media button "Play or pause"
    And I press the media button "Next track"
    Then viewers can hear "Rainy Window"

  # Telling quick presses from a held key is the window process's work (apps/desktop/src/hotkeys/host.ts), so that runs beside the Core here.
  @core @decks/command-from-a-hotkey @decks/two-things-on-the-same-keys @decks/counter-from-a-hotkey @decks/quick-presses-all-count @decks/widget-hotkey
  Scenario: Hotkeys of my own for a command, shield mode, a counter and a widget
    Given I have the command "!hype"
    And the counter "Deaths" is at 12
    And my overlay is open in OBS
    And these hotkeys are set:
      | hotkey                | keys       |
      | Run !hype             | Ctrl Alt H |
      | Shield mode on or off | Ctrl Alt H |
      | Deaths: add 1         | Ctrl Alt D |
      | Show or hide "Chat"   | Ctrl Alt W |
    When I use the hotkey "Ctrl + Alt + H"
    Then Activity says "!hype · by a hotkey"
    And in my chat, "Shield mode" is on
    When I use the hotkey "Ctrl + Alt + D"
    Then the counter "Deaths" is at 13
    And on stream, "Deaths" says "13"
    When I use the hotkey "Ctrl + Alt + D" 3 times
    Then the counter "Deaths" is at 16
    When I use the hotkey "Ctrl + Alt + W"
    Then on stream, "Chat" isn't showing
    When I use the hotkey "Ctrl + Alt + W"
    Then on stream, "Chat" is showing

  @core @decks/a-hotkey-with-nothing-to-do
  Scenario: A hotkey with nothing to do does no harm: skipping with nothing playing
    Given alerts are held
    And 2 alerts are waiting
    When I use the hotkey "Ctrl + Alt + S"
    Then no alert plays
    And 2 alerts are waiting

  @core @decks/starting-hotkeys @decks/hotkeys-after-a-restart @decks/reset-puts-hotkeys-back
  Scenario: The hotkeys I start with, my own after a restart, and back to the start
    Given I have just installed ShowSteward
    When I start ShowSteward
    Then these hotkeys are set:
      | hotkey                     | keys             |
      | Set off the panic button   | Ctrl Alt Shift P |
      | Undo the panic button      | Not set          |
      | Next part                  | Not set          |
      | Back to the part before    | Not set          |
      | Start or end the show      | Not set          |
      | Pause or resume alerts     | Ctrl Alt P       |
      | Skip this alert            | Ctrl Alt S       |
      | Replay the last alert      | Not set          |
      | Play or pause              | Ctrl Alt Space   |
      | Next track                 | Ctrl Alt →       |
      | Stream volume up           | Ctrl Alt ↑       |
      | Stream volume down         | Ctrl Alt ↓       |
      | Show or hide the dashboard | Ctrl Alt I       |
      | Switch to compact mode     | Not set          |
    When I make the command "!hype"
    And I set the hotkey "Run !hype" to "Ctrl + Alt + H"
    And I set the hotkey "Replay the last alert" to "Ctrl + Alt + R"
    And I clear the hotkey "Pause or resume alerts"
    And I turn off "Use the media buttons on my headphones and keyboard"
    And ShowSteward restarts
    Then these hotkeys are set:
      | hotkey                 | keys       |
      | Run !hype              | Ctrl Alt H |
      | Replay the last alert  | Ctrl Alt R |
      | Pause or resume alerts | Not set    |
    When I reset every hotkey
    Then there is no hotkey "Run !hype"
    And these hotkeys are set:
      | hotkey                 | keys       |
      | Replay the last alert  | Not set    |
      | Pause or resume alerts | Ctrl Alt P |
    And "Use the media buttons on my headphones and keyboard" is on

  @core @decks/which-keys-can-be-a-hotkey
  Scenario Outline: Which keys can be a hotkey
    Given I have just installed ShowSteward
    When I set the hotkey "Replay the last alert" to "<keys>"
    Then these hotkeys are set:
      | hotkey                | keys |
      | Replay the last alert | <is> |

    Examples:
      | keys           | is         |
      | Ctrl + Alt + R | Ctrl Alt R |
      | Alt + R        | Alt R      |
      | Windows + R    | Win R      |
      | F13            | F13        |
      | F24            | F24        |
      | F12            | Not set    |
      | Shift + R      | Not set    |
      | R              | Not set    |

  @core @decks/clearing-a-hotkey
  Scenario: Clearing a hotkey: one of my own goes, and one ShowSteward has stays without keys
    Given these hotkeys are set:
      | hotkey                | keys       |
      | Shield mode on or off | Ctrl Alt 1 |
      | Wins: add 1           | Ctrl Alt 2 |
    When I clear the hotkey "Shield mode on or off"
    And I clear the hotkey "Wins: add 1"
    And I clear the hotkey "Pause or resume alerts"
    Then there is no hotkey "Shield mode on or off"
    And there is no hotkey "Wins: add 1"
    And these hotkeys are set:
      | hotkey                 | keys    |
      | Pause or resume alerts | Not set |

  @core @decks/hotkey-for-something-deleted
  Scenario Outline: A hotkey for something I have deleted
    Given I have the <thing> "<name>"
    And my overlay is open in OBS
    And these hotkeys are set:
      | hotkey   | keys       |
      | <hotkey> | Ctrl Alt 3 |
    When I delete the <thing> "<name>"
    Then these hotkeys are set:
      | hotkey  | keys       |
      | <words> | Ctrl Alt 3 |
    When I use the hotkey "Ctrl + Alt + 3"
    Then nothing shows on stream
    And nothing is said in chat

    Examples:
      | thing     | name     | hotkey          | words                           |
      | command   | !hype    | Run !hype       | Run a command that was deleted  |
      | animation | Confetti | Play "Confetti" | Play an effect that was deleted |
      | rule      | Hello    | Run "Hello"     | Run a rule that was deleted     |
      | counter   | Deaths   | Deaths: add 1   | A counter that was deleted      |
      | wheel     | Forfeits | Spin "Forfeits" | Spin a wheel that was deleted   |

  @by-hand @to-build @9m/in-full-screen-game @9m/every-window-closed @decks/real-program-has-keys
  Scenario: My hotkeys in a full-screen game, with every window closed, and beside another program
    Given I am playing a game in full screen
    When I press Ctrl + Alt + P, Ctrl + Alt + I twice, and play on my keyboard
    Then alerts pause
    And the dashboard shows, then hides again
    And ShowSteward's music pauses or plays
    When I close every ShowSteward window, whose icon is still in the tray, and press Ctrl + Alt + P and then Ctrl + Alt + I
    Then alerts play again
    And the dashboard opens
    When I start ShowSteward after another program that uses Ctrl + Alt + S everywhere, and open the Hotkeys page
    Then "Skip this alert" says "Taken by another program"

  @by-hand @to-build @decks/real-headphones-taken-off
  Scenario: Taking real headphones off
    Given my headphones pause music when I take them off
    And "Use the media buttons on my headphones and keyboard" is off
    When I take them off while music is playing
    Then ShowSteward's music keeps playing
