Feature: The Panic button page

  @screen @9q/page-and-six-steps
  Scenario: The page and its switches
    Given OBS has the scenes:
      | scene         |
      | Gameplay      |
      | Be right back |
    When I open the Panic button page
    Then "Panic button" is under "Safety" in the Studio's menu
    And the page has the parts:
      | part             |
      | The button       |
      | Steps            |
      | Undo             |
      | Hotkeys          |
      | Try it           |
      | What viewers see |
      | Also on          |
    And "Steps" says "6 of 6 on"
    And "Switch scene" is set to "Be right back"
    And "What viewers see" says "Be right back"
    When I turn off "Turn on shield mode"
    Then "Steps" says "5 of 6 on"
    When I turn off "Show the panic button"
    Then "Dashboard and compact mode" says "Not shown"
    When I turn off every step
    Then the page says "Every step is off, so the panic button does nothing."
    And I can't press "Try it now"
    When I choose "Click once" for "To set it off"
    Then "To set it off" is set to "Click once"

  @screen @9q/switch-and-reorder-steps
  Scenario: The steps go in the order I want, by keyboard or by dragging
    Given I am on the Panic button page
    When I go to the grip of "The music" with the keyboard
    And I press the key "Up"
    Then "The music" is step 2 of 6
    And the keyboard is on the grip of "The music"
    And a screen reader says "Moved to 2 of 6"
    When I drag "The music" to place 3
    Then "The music" is step 3 of 6
    And the steps are numbered in their new order

  @screen @9q/add-steps
  Scenario: Adding steps of my own
    Given I am on the Panic button page
    When I press "Add a step"
    Then these say:
      | what                   | says                |
      | Mute an OBS source     | Undo puts back      |
      | Turn on an OBS filter  | Undo puts back      |
      | Emote-only chat        | Undo puts back      |
      | Subscribers-only chat  | Undo puts back      |
      | Pause timed messages   | Undo puts back      |
      | Send a message in chat | Can't be taken back |
    When I choose "Emote-only chat"
    And I press "Add a step"
    Then I can't press "Emote-only chat", as "In the list already"
    When I choose "Mute an OBS source"
    And I press "Add the step"
    Then the page says "Choose the OBS source."
    When I choose "Mic/Aux" for "OBS source"
    And I press "Add the step"
    And I press "Add a step"
    Then I can press "Mute an OBS source"
    And only these have "Remove":
      | step               |
      | Emote-only chat    |
      | Mute an OBS source |

  @screen @panic/removed-steps-in-any-order
  Scenario Outline: Steps removed by mistake come back where they were, with the words I changed
    Given panic has these steps of my own:
      | step                   | for              |
      | Emote-only chat        |                  |
      | Send a message in chat | Back in a minute |
    And I am on the Panic button page
    When I change "Back in a minute" to "Short break" in "Send a message in chat"
    Then "Send a message in chat" says "Short break"
    And ShowSteward is asked to "Save panic's steps"
    When I press "Remove" on "Emote-only chat"
    And I press "Remove" on "Send a message in chat"
    Then "Steps" says "6 of 6 on"
    When I undo removing "<first>"
    And I undo removing "<then>"
    Then "Emote-only chat" is step 7 of 8
    And "Send a message in chat" is step 8 of 8
    And "Send a message in chat" says "Short break"

    Examples:
      | first                  | then                   |
      | Emote-only chat        | Send a message in chat |
      | Send a message in chat | Emote-only chat        |

  @screen @9q/missing-scene-and-links
  Scenario: The scene I chose has gone from OBS
    Given OBS has the scenes:
      | scene    |
      | Gameplay |
      | Raid     |
    And "Switch scene" is set to "Break"
    And panic is on
    When I open the Panic button page from "Choose a scene"
    Then the keyboard is on "Switch scene"
    And these say:
      | what         | says                                                             |
      | Switch scene | There's no scene called "Break" in OBS any more. Choose another. |
    When I choose "Raid" for "Switch scene"
    Then the page doesn't say "Choose another."
    When I delete the scene "Raid" in OBS
    Then these say:
      | what         | says                                                            |
      | Switch scene | There's no scene called "Raid" in OBS any more. Choose another. |

  @screen @9q/change-hotkey
  Scenario: The panic hotkey, on the Hotkeys page and on its own
    Given "Pressing the hotkey" is set to "Twice within 2 seconds"
    When I open the Hotkeys page
    Then the first group is "Panic button"
    And these say:
      | what                     | says                                  |
      | Set off the panic button | Press twice within 2 seconds (change) |
      | Undo the panic button    |                                       |
    When I press "Change how the panic button's hotkey is pressed"
    Then the Panic button page opens
    When I change the hotkey for "Set off the panic button" to "Ctrl + Alt + F9"
    Then "Set off the panic button" says "Working"
    And "Also on" says "Ctrl Alt F9"

  @screen @panic/no-scene-warning @panic/only-so-many-steps
  Scenario: The page says what is missing, and when it is full
    Given OBS has the scenes:
      | scene    |
      | Gameplay |
    And panic has 12 steps of my own
    When I open the Panic button page
    Then these say:
      | what         | says                                                                             |
      | Switch scene | No scene in OBS is called Be right back. Choose one, or this step can't be done. |
      | Add a step   | There can be 12 steps of your own. Remove one to add another.                    |

  @screen @panic/try-says-how-it-went @panic/try-asks-while-live
  Scenario: Trying it from the page, and being asked first while I am live
    Given I am not live
    And I am not signed in to Twitch
    And OBS has the scenes:
      | scene         |
      | Gameplay      |
      | Be right back |
    And I am on the Panic button page
    When I press "Try it now"
    Then the page says:
      | words                                                                                                                                                       |
      | Panic is on. 4 of 6 steps done.                                                                                                                             |
      | Followers-only chat, Turn on shield mode: ShowSteward isn't connected to Twitch, so it can't change your chat. You or a mod can do it in Twitch's own chat. |
    When I press "Undo"
    And OBS starts streaming
    And I press "Try it now"
    Then I am asked "You're live. Try the panic button anyway?"
    And the page says what viewers will see until I press Undo
    And panic is off
    When I answer "Try it"
    Then panic is on
