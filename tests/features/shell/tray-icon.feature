Feature: ShowSteward's icon beside the clock

  @by-hand @to-build @1/tray-icon-is-chair @1/tray-menu @shell/tray-brings-window-back @shell/tray-menu-while-live
  Scenario: The icon, its menu, and getting the window back
    Given ShowSteward is running and I am not live
    When I look beside the clock
    Then ShowSteward's icon is a small chair, and I can tell it is one
    When I click it with the right button
    Then the menu starts with "ShowSteward · Running"
    And below it are "Open dashboard", "Compact mode", "Open Studio", "Pause alerts", "Pause music", "Panic" and "Quit ShowSteward"
    When I close the dashboard with X, and click the icon
    Then the dashboard comes back, and it does too when I choose "Open dashboard"
    When I go live with "Night Drive" playing, and click it with the right button
    Then the menu starts with "ShowSteward · live" and how long I have been live
    And "Pause music" has "Night Drive" beside it

  @core @shell/tray-says-how-it-is @shell/tray-told-i-am-live @shell/tray-dots @shell/tray-problem-while-live
  Scenario Outline: What the tray icon is told when <how things are>
    Given OBS has the scenes:
      | scene  | layout |
      | Gaming | Main   |
      | BRB    |        |
    And the scene on air is "<scene>"
    And the overlay server <starts>
    And I <am live>
    When ShowSteward restarts
    Then the tray icon has:
      | what      | is      |
      | How it is | <words> |
      | A problem | <kind>  |
      | My stream | <live>  |

    Examples:
      | how things are                 | scene  | starts      | am live                 | words                                                                                               | kind      | live      |
      | the overlays can't start       | Gaming | can't start | am not live             | Problem: The overlay server could not start, so OBS cannot load overlays.                           | a problem | not live  |
      | that happens while I am live   | Gaming | can't start | have been live for 1:42 | Problem: The overlay server could not start, so OBS cannot load overlays.                           | a problem | live 1:42 |
      | everything works               | Gaming | starts      | am not live             | Running · overlays on their port                                                                    | none      | not live  |
      | all is well while I am live    | Gaming | starts      | have been live for 1:42 | Running · overlays on their port                                                                    | none      | live 1:42 |
      | the overlay isn't in the scene | BRB    | starts      | am not live             | Problem: The ShowSteward Overlay is not in "BRB", the scene on air, so viewers will not see alerts… | a warning | not live  |

  @core @shell/tray-pauses-alerts @shell/panic-from-tray @shell/tray-opens-studio @6d/tray-panic-and-undo
  Scenario: What I choose from the tray happens at once
    Given I am live
    And every ShowSteward window is closed
    When I press "Pause alerts" on "the tray icon"
    And Kettle_Kat follows me
    Then Kettle_Kat's follow alert is waiting
    When I press "Resume alerts" on "the tray icon"
    Then Kettle_Kat's follow alert plays
    And the tray icon has:
      | what   | is      |
      | Alerts | running |
    When I press "Panic" on "the tray icon"
    Then panic is on
    And the tray icon has:
      | what  | is |
      | Panic | on |
    When I press "Undo the panic button" on "the tray icon"
    Then panic is off
    And the tray icon has:
      | what  | is  |
      | Panic | off |
    When I press "Open Studio" on "the tray icon"
    Then the Studio opens
    And the dashboard isn't open

  @core @shell/tray-icon-comes-back @shell/tray-icon-keeps-closing
  Scenario: The tray icon stops by itself, and once too often
    When the tray icon stops 5 times in 10 minutes
    And 1 second passes
    Then ShowSteward's tray icon is running
    When Kettle_Kat follows me
    Then Kettle_Kat's follow alert plays
    When the tray icon stops
    And 1 second passes
    Then ShowSteward's tray icon isn't running
    And the check "tray" says "The tray icon kept closing and was not restarted. Quit and reopen ShowSteward to get it back."
