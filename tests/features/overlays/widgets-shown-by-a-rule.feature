Feature: A rule shows and hides a widget

  @core @32e/command-shows-label @32e/label-from-real-chat
  Scenario: A chat command shows a widget for a while
    Given the widget "Socials" is off
    And I have the command "!socials", with:
      | what   | is                                                  |
      | Step 1 | Show Text: Socials for 20 seconds, then put it back |
      | Step 2 | Say "Find me everywhere!"                           |
    When Kettle_Kat says "!socials" in chat
    Then on stream, "Socials" is showing
    And ShowSteward says "Find me everywhere!" in chat
    When 15 seconds pass
    And Rookwood says "!socials" in chat
    And 19 seconds pass
    Then on stream, "Socials" is showing
    When 1 second passes
    Then on stream, "Socials" isn't showing
    When Kettle_Kat says "!socials" in chat
    Then on stream, "Socials" is showing
    When ShowSteward restarts
    Then on stream, "Socials" isn't showing

  @core @32e/label-hidden-for-seconds
  Scenario: A widget hidden for 2 seconds comes back, unless I choose otherwise meanwhile
    Given the widget "Socials" is on
    And I have these rules:
      | name  | step                              |
      | Blink | Hide Text: Socials for 2 seconds  |
      | Away  | Hide Text: Socials for 20 seconds |
      | Here  | Show Text: Socials for 20 seconds |
    When the rule "Blink" runs
    Then on stream, "Socials" isn't showing
    When 2 seconds pass
    Then on stream, "Socials" is showing
    When the rule "Away" runs
    And I turn off the widget "Socials"
    And 20 seconds pass
    Then on stream, "Socials" isn't showing
    When the rule "Here" runs
    And I turn on the widget "Socials"
    And 20 seconds pass
    Then on stream, "Socials" is showing

  @core @overlays/switched-with-no-time
  Scenario Outline: With no time set, a widget stays as the rule left it
    Given the widget "Socials" is <before>
    And I have these rules:
      | name    | step                 |
      | Socials | <step> Text: Socials |
    When the rule "Socials" runs
    Then on stream, "Socials" <after> showing
    When ShowSteward restarts
    Then on stream, "Socials" <after> showing

    Examples:
      | before | step   | after |
      | on     | Hide   | isn't |
      | on     | Show   | is    |
      | on     | Switch | isn't |
      | off    | Show   | is    |
      | off    | Hide   | isn't |
      | off    | Switch | is    |

  @core @overlays/every-layout-or-one
  Scenario: A rule hides a widget in one layout, or in every layout that has it
    Given I have the widget "Socials"
    And I have the layout "Gaming"
    And I copied "Socials" from the layout "Main" to the layout "Gaming"
    And I have these rules:
      | name       | step                                            |
      | In one     | Hide Text: Socials on: Only Gaming              |
      | Everywhere | Hide Text: Socials on: Every layout that has it |
    When the rule "In one" runs
    Then the layout "Main" has:
      | widget  | is      |
      | Socials | showing |
    And the layout "Gaming" has:
      | widget  | is     |
      | Socials | hidden |
    When the rule "Everywhere" runs
    Then the layout "Main" has:
      | widget  | is     |
      | Socials | hidden |
    And the layout "Gaming" has:
      | widget  | is     |
      | Socials | hidden |

  @screen @overlays/widget-of-rule-is-gone
  Scenario: Show a widget only for a while, and a widget that has gone from my layouts
    Given I have the widget "Socials"
    And I have the rule "Socials", with:
      | what | is                 |
      | Step | Show Text: Socials |
    And I have the rule "Socials" open
    When I open "Show Text: Socials"
    And I turn on "Only for a while, then put it back"
    Then "For how many seconds" has the words "20"
    And the page says "Show Text: Socials"
    And the page says "On every layout that has it, for 20 seconds, then back"
    When I press "Save"
    And the widget "Socials" is deleted in another window
    Then the page says "What it shows or hides is not in your layouts any more. Choose it again."

  @core @overlays/rule-with-widget-gone
  Scenario: A rule whose widget is gone carries on with its other steps
    Given I have the widget "Socials"
    And I have the widget "Goal bar"
    And I have the rule "Soon", with:
      | what   | is                 |
      | Step 1 | Hide Text: Socials |
      | Step 2 | Say "Back soon"    |
    When I delete the widget "Socials"
    And the rule "Soon" runs
    Then the rule "Soon" says "What this rule shows or hides is not in any layout any more. Choose it again in the rule."
    And ShowSteward says "Back soon" in chat
    And on stream, "Goal bar" is showing
