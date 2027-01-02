Feature: The Hotkeys page

  @screen @9m/hotkeys-page @decks/volume-is-one-row @9m/set-and-change-keys @decks/a-key-alone-refused
  Scenario: A new copy already has some hotkeys, and I set another
    Given I have just installed ShowSteward
    When I open the Hotkeys page
    Then the page says "These work when ShowSteward is in the background"
    And the page says:
      | words                |
      | Panic button         |
      | Running order        |
      | Alerts               |
      | Music                |
      | Commands and effects |
      | Windows              |
    And these say:
      | what                    | says                |
      | Pause or resume alerts  | Ctrl Alt P · Working |
      | Stream volume up / down | Ctrl Alt ↑ / ↓      |
      | Replay the last alert   | Not set             |
    And "Use the media buttons on my headphones and keyboard" is on
    When I press "Set" on "Replay the last alert"
    And I press the key "R"
    Then I am told "Use Ctrl or Alt with it, so typing in your game or chat never sets it off. F13 to F24 can be used alone."
    And the page says "Press the keys for Replay the last alert"
    When I press the key "Esc"
    Then "Replay the last alert" says "Not set"
    When I press "Set" on "Replay the last alert"
    And I press the key "Ctrl + Alt + R"
    Then "Replay the last alert" says "Ctrl Alt R · Working"
    When I press "Change" on "Replay the last alert"
    And I press the key "Windows + Alt + R"
    Then "Replay the last alert" says "Alt Win R · Working"

  @screen @mac @decks/command-key-on-a-mac
  Scenario: The Command key has its own name on a Mac
    Given ShowSteward is on a Mac
    And I am on the Hotkeys page
    When I press "Set" on "Replay the last alert"
    And I press the key "Command + Alt + R"
    Then "Replay the last alert" says "Alt Command R · Working"

  @screen @decks/esc-leaves-a-hotkey @decks/volume-asks-for-two @decks/alt-gr-asks-twice
  Scenario: Changing keys: Esc, the two for the volume, and keys that type a character
    Given I am on the Hotkeys page
    And on my keyboard, "Ctrl + Alt + E" types "é"
    When I press "Change" on "Pause or resume alerts"
    And I press the key "Esc"
    Then "Pause or resume alerts" says "Ctrl Alt P · Working"
    When I press "Change" on "Stream volume up / down"
    And I press the key "Ctrl + Alt + U"
    Then the page says "Press the keys for Stream volume down"
    When I press the key "Ctrl + Alt + J"
    Then "Stream volume up / down" says "Ctrl Alt U / J · Working"
    When I press "Set" on "Replay the last alert"
    And I press the key "Ctrl + Alt + E"
    Then I am told 'Ctrl + Alt + E types "é" on your keyboard, so typing that would set this off. Press it again to use it anyway, or choose other keys.'
    And these hotkeys are set:
      | hotkey                | keys    |
      | Replay the last alert | Not set |
    When I press the key "Ctrl + Alt + E"
    Then "Replay the last alert" says "Ctrl Alt E · Working"

  @screen @9m/command-hotkey @74/overlay-hotkey @decks/same-keys-are-said @9m/reset-all-hotkeys @decks/reset-hotkeys-said
  Scenario: Adding hotkeys of my own, two on the same keys, and resetting them all
    Given I have the command "!hype"
    And "Chat" is in the layout "Main"
    And I am on the Hotkeys page
    When I press "Add a hotkey for a command, effect or rule"
    Then "Hide or show the whole overlay" is under "Overlay"
    And 'Show or hide "Chat"' is under "Overlay"
    When I add the hotkey "Run !hype" on the keys "Ctrl + Alt + H"
    And I add the hotkey "Shield mode on or off" on the keys "Ctrl + Alt + H"
    Then "Run !hype" is under "Commands and effects"
    And these say:
      | what                  | says                          |
      | Run !hype             | Ctrl Alt H · Working           |
      | Shield mode on or off | Ctrl Alt H · Same as Run !hype |
    When I press "Reset all"
    Then I am asked "Reset every hotkey?"
    When I answer "Cancel"
    Then "Run !hype" says "Ctrl Alt H · Working"
    When I press "Reset all"
    And I answer "Reset all"
    Then I am told "Hotkeys reset to the starting set"

  @screen @9m/keys-already-taken @decks/try-keys-again @decks/several-keys-taken
  Scenario: Another program has my keys
    Given another program has the keys "Ctrl + Alt + S"
    And another program has the keys "Ctrl + Alt + P"
    When I open the Hotkeys page
    Then the page says "2 shortcuts are already taken by other programs"
    And these say:
      | what                   | says                     |
      | Skip this alert        | Taken by another program |
      | Pause or resume alerts | Taken by another program |
    When no other program has the keys "Ctrl + Alt + P"
    And I press "Try again"
    Then "Pause or resume alerts" says "Ctrl Alt P · Working"
    And the page says "Ctrl + Alt + S is already taken by another program"
    And the page says:
      | words                                         |
      | so "Skip this alert" won't work at the moment |
    When I press "Try again"
    And 1 second passes
    Then I am told "Still taken by another program"
    When no other program has the keys "Ctrl + Alt + S"
    And I press "Try again"
    And 1 second passes
    Then I am told "That shortcut works now"
    And the page doesn't say "is already taken by another program"

  @screen @decks/what-a-hotkey-row-says
  Scenario: A computer that lets no program have hotkeys
    Given my computer lets no program have hotkeys
    When I open the Hotkeys page
    Then in the Studio's menu, "Hotkeys" is under "App" and after "Appearance"
    And "Pause or resume alerts" says "Can't work on this system"

  @screen @decks/media-switch-in-both-places
  Scenario: The switch for the media buttons is in two places
    Given "Use the media buttons on my headphones and keyboard" is on
    And I am on the Hotkeys page
    When I turn off "Use the media buttons on my headphones and keyboard"
    And I open the Music settings page
    Then "Use the media buttons on my headphones and keyboard" is off
    When I turn on "Use the media buttons on my headphones and keyboard"
    And I open the Hotkeys page
    Then "Use the media buttons on my headphones and keyboard" is on
    When I open the Music settings page
    And I turn off "Use the media buttons on my headphones and keyboard"
    And I open the Hotkeys page
    Then "Use the media buttons on my headphones and keyboard" is off

  @screen @9m/counter-hotkey @decks/counter-hotkey-everywhere @9n/counter-on-deck @decks/counter-button-goes-in-a-free-place @decks/counters-list-its-buttons @decks/from-a-counter-to-the-layout
  Scenario: A counter on a hotkey and on my phone's deck, set from its own page
    Given I have these counters:
      | name   |
      | Deaths |
      | Wins   |
    And my phone's deck has a free place between two buttons
    And I have the counter "Deaths" open
    When I press "Set" on "Add 1"
    And I press the key "Ctrl + Alt + D"
    Then the hotkey "Add 1" says "Ctrl Alt D · Working"
    When I press "Add a deck button"
    Then I am told "Added to your Main page"
    And the page says '1 deck button: "Deaths +" on your Main page'
    And "Deaths +" is in the free place, with every other button where it was
    When I press "Edit deck layout"
    Then the Deck layout page opens
    And "Deaths +" is in view
    When I open the Counters page
    Then the list has:
      | Counter | Hotkeys and deck      |
      | Deaths  | Ctrl Alt D · 1 button |
      | Wins    | None                  |
    When I open the Hotkeys page
    Then "Deaths: add 1" is under "Counters"

  @screen @decks/no-room-for-a-counter-button
  Scenario: The phone's deck is full
    Given my phone's deck has no free place
    And I have the counter "Deaths" open
    When I press "Add a deck button"
    Then I am told "No room for a deck button"
    And ShowSteward isn't asked to do anything
