Feature: Extra windows for other monitors

  @screen @91/make-the-first-window @91/same-panel-in-both
  Scenario: Making a window and using it beside the dashboard
    Given my overlay is open in OBS
    And the counter "Deaths" is at 3
    And the Counters panel is on my dashboard
    When I open the dashboard
    And I press "New window" on "Windows"
    And I type "Chat" in "Name"
    And I add the panels "Chat, Counters and Activity" there
    And I press "Done"
    Then my extra windows are:
      | window | panels                   |
      | Chat   | Chat, Counters, Activity |
    When I add 1 to "Deaths" in the window "Chat"
    And Kettle_Kat follows me
    Then both windows say "Deaths" is at 4
    And both windows list "Kettle_Kat followed" 1 time
    And Kettle_Kat's follow alert plays

  @screen @shell/windows-menu-when-empty @shell/empty-new-window
  Scenario: The first one
    Given I have no extra windows
    When I open the dashboard
    And I press "Windows"
    Then the menu "Windows" has:
      | choice     | under it                      | beside it |
      | New window | Put panels on another monitor |           |
    When I press "New window"
    Then the window "Window 1" opens
    And the window "Window 1" says "Nothing in this window yet"
    And the keyboard is on "Name"
    And all of "Window 1" is selected

  @screen @shell/menu-marks-open-windows @shell/no-fifty-first-window @shell/windows-button-stays
  Scenario: The menu on the smallest dashboard, up to the last window I can have
    Given I have these extra windows:
      | window | panels         |
      | Chat   | Chat           |
      | Mods   | Chatters, Chat |
    And the window "Mods" isn't open
    And the dashboard is as small as it goes
    When I open the dashboard
    And I press "Windows"
    Then the menu "Windows" has:
      | choice     | under it       | beside it |
      | Chat       | Chat           | Open      |
      | Mods       | Chatters, Chat |           |
      | New window |                |           |
    When I have 50 extra windows
    Then I can't press "New window", as "50 at most"

  @screen @shell/window-names
  Scenario Outline: A window named "<typed>"
    Given I have the extra window "Chat", with the panels "Chat"
    When I open the window "Chat"
    And I press "Edit window"
    And I type "<typed>" in "Name"
    And I press "Done"
    Then the title bar says "<kept>"

    Examples:
      | typed                                           | kept                                     |
      | Mods                                            | Mods                                     |
      |                                                 | Chat                                     |
      | A name that is much longer than it has room for | A name that is much longer than it has r |

  @core @91/close-keeps-it @shell/no-window-twice @91/closes-with-dashboard @91/open-again-after-quit
  Scenario: Windows open and close with the dashboard, and are kept
    Given I have the extra window "Chat", with the panels "Chat"
    And I have the extra window "Mods", with the panels "Chatters"
    And I have the dashboard open
    When I open the Studio
    And I close the window "Mods"
    And I close the dashboard
    Then the window "Chat" isn't open
    And the Studio is open
    When I open the dashboard
    Then the window "Chat" opens
    And the window "Mods" isn't open
    When ShowSteward restarts
    Then the window "Chat" opens
    And the window "Mods" isn't open
    When I press "Chat" on "Windows"
    Then the window "Chat" comes to the front
    And no other window opens

  @core @shell/closed-window-has-its-panels
  Scenario: Opening one I closed
    Given I have the extra window "Mods", with the panels "Chatters"
    And I have the dashboard open
    When I close the window "Mods"
    And ShowSteward restarts
    Then the window "Mods" isn't open
    When I press "Mods" on "Windows"
    Then the window "Mods" opens
    And the extra window "Mods" is as I left it

  @screen @91/delete-with-undo @shell/deleting-a-window @shell/deleting-says-so
  Scenario: Deleting one, and changing my mind
    Given I have these extra windows:
      | window | panels   |
      | Chat   | Chat     |
      | Mods   | Chatters |
      | Music  | Music    |
    When I open the window "Mods"
    And I press "Edit window"
    And I press "Delete window"
    Then the window "Mods" closes
    And the dashboard says "Deleted “Mods”"
    When I press "Undo"
    Then my extra windows are:
      | window | panels   |
      | Chat   | Chat     |
      | Mods   | Chatters |
      | Music  | Music    |
    And the window "Mods" is open

  @screen @91/panels-as-on-dashboard @shell/removed-panel-comes-back @shell/nothing-left-to-add @shell/arrangement-kept-when-narrow @shell/fold-a-panel-there
  Scenario: Arranging its panels leaves the dashboard as it is
    Given I have the extra window "Side", with the panels "Chat, Counters and Activity"
    When I open the window "Side"
    And I press "Edit window"
    And I drag the panel "Counters" to the right of "Chat"
    And I drag the edge between "Chat" and "Counters" to the left
    And I press "Remove" on "Counters"
    Then the window "Side" has, in this order:
      | panel    |
      | Chat     |
      | Activity |
    When I press "Undo"
    Then "Counters" is right of "Chat"
    When I press "Done"
    Then the edge between "Chat" and "Counters" is where I left it
    And my dashboard is as I left it
    When the window "Side" is 340 by 420
    Then "Counters" is right of "Chat"
    When I choose "Collapse" in the menu of "Counters"
    Then "Counters" is a narrow strip with its name on it
    And "Chat" and "Counters" fill the width of the window

  @screen @shell/panels-by-keyboard
  Scenario: Moving, adding and removing panels
    Given I have the extra window "Side", with the panels "Chat, Counters and Activity"
    When I open the window "Side"
    And I press "Edit window"
    And I press "Add panel"
    Then every panel but "Chat, Counters and Activity" is in the list
    When I press the key "Up" on the grip of "Activity"
    Then "Activity" is above "Counters"
    When I press "Remove" on "Counters"
    And I press "Done"
    Then the window "Side" has, in this order:
      | panel    |
      | Chat     |
      | Activity |
    And my dashboard is as I left it

  @screen @91/only-panels-and-stripes @shell/no-panic-in-extra-window @shell/opens-in-its-own-window @91/light-and-dark
  Scenario: Only panels, in the look of the rest, and what they open stays there
    Given I have the extra window "Side", with the panels "Chat, Counters and Activity"
    And "Theme" is set to "Dark"
    And I have the dashboard open
    When I start a rehearsal
    Then these are where:
      | what                    | dashboard | window "Side" |
      | the rehearsal's stripes | yes       | yes           |
      | the rehearsal's buttons | yes       | no            |
    And both windows are dark
    When I end the rehearsal
    Then these are where:
      | what                    | dashboard | window "Side" |
      | the rehearsal's summary | yes       | no            |
    When my stream starts
    And my microphone is muted
    Then these are where:
      | what                            | dashboard | window "Side" |
      | Panic                           | yes       | no            |
      | the warning about my microphone | yes       | no            |
      | the bar at the left             | yes       | no            |
    When I open the Appearance page
    And I set "Theme" to "Light"
    Then both windows are light
    When these people chat:
      | who        | says  |
      | Kettle_Kat | Hello |
    Then in the window "Side" these open there:
      | button       | on                   | opens             |
      | …            | Counters             | the menu          |
      | View profile | Kettle_Kat's message | Kettle_Kat's card |
      | Ban          | Kettle_Kat's card    | the question      |

  @screen @91/narrow-and-large-text
  Scenario: As small as it goes, with larger text
    Given I have the extra window "Side", with the panels "Chat, Counters and Activity"
    And the window "Side" is 340 by 420
    And "Text size" is set to "125%"
    When I open the window "Side"
    And I press "Edit window"
    Then these are in view:
      | what          |
      | Name          |
      | Edit window   |
      | Add panel     |
      | Delete window |
      | Done          |
    And nothing sticks out of the window
    When the dashboard is as small as it goes
    Then these are in view:
      | what        |
      | Panic       |
      | Windows     |
      | Edit layout |
