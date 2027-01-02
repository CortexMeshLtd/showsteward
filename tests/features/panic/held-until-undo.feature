Feature: What arrives while panic is on

  Background:
    Given I am signed in to Twitch
    And OBS has the scenes:
      | scene         | layout |
      | Gameplay      | Main   |
      | Be right back | Main   |
    And the scene on air is "Gameplay"

  @core @6d/alerts-held-during-panic @6d/undo-offers-held-alerts
  Scenario Outline: Alerts wait while panic is on, and then until I let them play
    Given on stream, "Goal bar" is showing
    When I set off panic
    And Kettle_Kat follows me
    And SubSam subscribes at tier 1
    Then nothing shows on stream
    And 2 alerts are waiting
    When I undo panic
    Then on stream, "Goal bar" is showing
    And no alert plays
    And 2 alerts are waiting
    When I press "<button>"
    Then <alerts> for Kettle_Kat and SubSam

    Examples:
      | button               | alerts                |
      | Catch up in one      | 1 alert plays         |
      | Play them one by one | 2 alerts play in turn |

  @core @6d/drop-everything-held @9w/drop-everything-held
  Scenario: Spam can be thrown away from my phone, and costs nobody anything
    Given I have the command "!hello", with:
      | what | is       |
      | Cost | 50 Coins |
    And chatting earns nothing
    And Kettle_Kat has 100 Coins
    When I set off panic
    And Rookwood follows me
    And Kettle_Kat says "!hello" in chat
    And I turn on "Drop everything held" on my phone
    Then "Drop everything held" is on
    When I undo panic from "my phone"
    Then no alert plays
    And 0 alerts are waiting
    And nothing is said in chat
    And Kettle_Kat has 100 Coins
    And Activity says "1 chat command held meanwhile was dropped"
    When I replay Rookwood's follow alert
    Then Rookwood's follow alert plays

  @core @panic/drop-can-be-unticked
  Scenario Outline: "Drop everything held" starts as I chose, and nothing is thrown away before Undo
    Given "Alerts that arrive while panic is on" is set to "<choice>"
    When I set off panic
    And Kettle_Kat follows me
    Then "Drop everything held" is <at first>
    When I turn <instead> "Drop everything held"
    And I undo panic
    Then <left> are waiting
    When I set off panic
    Then "Drop everything held" is <at first>

    Examples:
      | choice                        | at first | instead | left     |
      | Hold them, and ask after Undo | off      | on      | 0 alerts |
      | Let them go                   | on       | off     | 1 alert  |

  @core @6d/commands-wait-during-panic
  Scenario: Everyone's commands wait until everything is back, my own too
    Given I have the command "!hello", with:
      | what          | is         |
      | Reply in chat | Hi, {user} |
    When I set off panic
    And Kettle_Kat says "!hello" in chat
    And ModMina says "!hello" in chat
    And I say "!hello" in chat
    Then nothing is said in chat
    And 3 commands are held
    When I undo panic
    Then everything panic changed is back before "!hello" runs
    And the command "!hello" runs 3 times
    When I set off panic
    And Kettle_Kat says "!hello" in chat
    And I undo panic
    Then Activity says "1 chat command held meanwhile runs now"

  @core @panic/hundred-commands-held
  Scenario Outline: At most 100 commands are held
    Given I have the command "!hello"
    When I set off panic
    And <typed> people say "!hello" in chat
    And I undo panic
    Then only the first 100 to say "!hello" are answered, in the order they came
    And Activity says "<words>"

    Examples:
      | typed | words                                                                                          |
      | 100   | 100 chat commands held meanwhile run now                                                       |
      | 101   | 100 chat commands held meanwhile run now; 1 more came than ShowSteward holds, and was dropped  |
      | 102   | 100 chat commands held meanwhile run now; 2 more came than ShowSteward holds, and were dropped |

  @core @6d/stop-alerts-off
  Scenario: Panic without stopping alerts still hides them
    Given "Stop alerts and effects" is off
    And I have the command "!hello"
    When I set off panic
    And Kettle_Kat follows me
    And Kettle_Kat says "!hello" in chat
    Then nothing shows on stream
    And viewers hear nothing
    And nothing is said in chat
    And Activity says "Not shown: the overlay was hidden"

  @core @panic/my-own-hold-stays
  Scenario: My own hold is still on after Undo
    Given alerts are held
    And Kettle_Kat's follow alert is waiting
    When I set off panic
    And I undo panic
    Then alerts are held
    And 0 alerts are waiting
    When SubSam subscribes at tier 1
    Then SubSam's sub alert is waiting
    When I let alerts play again
    Then SubSam's sub alert plays
    When all the alerts have played
    And I replay Kettle_Kat's follow alert
    Then Kettle_Kat's follow alert plays
