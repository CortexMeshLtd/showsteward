Feature: The Help panel

  @screen @32f/help-key-in-studio @shell/help-question-mark
  Scenario: Opening and closing Help in the Studio, by the keyboard and by its button
    Given I am on the General page
    And the keyboard is on "Start with Windows"
    When I press the key "F1"
    Then "Help" opens
    And the page says "What's not working?"
    When I press the key "Esc"
    Then "Help" closes
    And the keyboard is on "Start with Windows"
    When I press "Help"
    Then "Help" opens
    When I press "Help"
    Then "Help" closes

  @screen @shell/search-in-help @shell/esc-clears-help-search
  Scenario: Searching in Help
    When I open the dashboard
    And I press "Help"
    And I type "no sound on stream" in "Describe the problem"
    Then the list "What's not working?" has only "Music plays but viewers can't hear it"
    And "Music plays but viewers can't hear it" is open
    When I type "zzz" in "Describe the problem"
    Then the page says "Nothing matches that. Try other words, or show every problem."
    And I can press "Show every problem"
    When I press the key "Esc"
    Then "Describe the problem" is empty
    And "Help" is open

  @screen @32f/five-problems @shell/steps-of-each-problem @shell/did-this-help
  Scenario: The problems streamers have most, and their steps
    When I open the dashboard
    And I press "Help"
    Then the list "What's not working?" has:
      | problem                               | steps | open | button               |
      | My alerts don't show in OBS           | 4     | yes  | Run the check for me |
      | Music plays but viewers can't hear it | 3     |      | Run the check for me |
      | Chat isn't updating                   | 3     |      | Run the check for me |
      | Ko-fi donations don't appear          | 3     |      | Run the check for me |
      | My phone can't find the deck          | 3     |      | Run the check for me |
      | I can't make channel point rewards    |       |      | See why              |
    When I open "Chat isn't updating"
    And I press "Yes" on "Chat isn't updating"
    Then I am told "Thanks. Glad it's sorted"
    When I press "No" on "Chat isn't updating"
    Then the keyboard is on "Create a support bundle"
    When I press "See why" on "I can't make channel point rewards"
    Then the Channel rewards page opens

  @screen @shell/still-stuck
  Scenario: Nothing there helps, so I make a support bundle
    When I open the dashboard
    And I press "Help"
    And I press "Create a support bundle"
    Then the Diagnostics page opens
    And "Help" isn't open

  @screen @32f/help-key-on-dashboard @32f/narrow-help-panel
  Scenario Outline: Help on a dashboard <width> pixels wide
    Given the dashboard is <width> by 700
    When I open the dashboard
    And I press the key "F1"
    Then "Help" is under the top bar
    And "Help" is <wide>
    And I can press "Windows"
    When I press "Help"
    Then "Help" closes

    Examples:
      | width | wide                               |
      | 899   | "as wide as the window"            |
      | 900   | "at the right, with the page beside it" |

  @screen @shell/no-help-over-a-question @93/question-keeps-and-returns-focus
  Scenario: A question keeps the keyboard until I answer, and Help waits
    Given I am on the Hotkeys page
    When I go to "Reset all" with the keyboard
    And I press the key "Enter"
    Then I am asked "Reset every hotkey?"
    When I press the key "F1"
    Then "Help" isn't open
    When I press the key "Tab" 3 times
    Then the keyboard is still in the question
    When I press the key "Esc"
    Then I am not asked anything
    And the keyboard is on "Reset all"

  @screen @32f/run-check-on-deck @shell/what-the-check-found @shell/check-names-the-one-fault
  Scenario Outline: The check for "<problem>", when <how things are>
    Given my connections are:
      | what   | is   |
      | <what> | <is> |
    When I open the dashboard
    And I press "Help"
    And I open "<problem>"
    And I press "Run the check for me" on "<problem>"
    Then "<title>" opens
    And the page says "<words>"
    When I press "Close"
    Then "Help" is open
    And the keyboard is on "Run the check for me"

    Examples:
      | problem                               | how things are     | what                | is               | title                      | words                                                                             |
      | My phone can't find the deck          | the deck is off    | Web deck            | not set up       | Checking the web deck      | Nothing here is broken. Not set up yet: Web deck.                                 |
      | My alerts don't show in OBS           | everything works   |                     |                  | Checking your alerts       | Everything here is working. If it still goes wrong, work through the steps.       |
      | My alerts don't show in OBS           | OBS closes live    | OBS                 | closed while live | Checking your alerts       | Found it. OBS is not open.                                                       |
      | Music plays but viewers can't hear it | the music's source is gone | ShowSteward Music | missing from OBS | Checking ShowSteward Music | Found it. It is missing from OBS. Music can't reach your stream until it's back. |
