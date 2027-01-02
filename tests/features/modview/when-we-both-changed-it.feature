Feature: When a moderator and I changed the same thing

  Background:
    Given ModMina is "Trusted" in my mod view
    And I have the wheel "Forfeits"
    And while ShowSteward was closed, ModMina saved a choice for "Forfeits" for later, from a copy made before I last changed it

  @core @83/held-change-meets-yours @modview/question-waits-a-week
  Scenario: I am asked which to keep, and mine stays for as long as I don't answer
    When I start ShowSteward
    Then I am asked which "Forfeits" to keep
    And the wheel "Forfeits" is as I left it
    When I answer "Not now"
    And 8 days pass
    Then the wheel "Forfeits" is as I left it
    And Activity says "ModMina's change to the wheel Forfeits wasn't made: it waited too long for an answer"

  @core @modview/not-now-asks-again
  Scenario: "Not now" asks me again the next time ShowSteward starts
    Given I started ShowSteward
    When I answer "Not now"
    And ShowSteward restarts
    Then I am asked which "Forfeits" to keep
    And the wheel "Forfeits" is as I left it

  @core @modview/answer-which-to-keep
  Scenario Outline: My answer
    Given it is "Friday 20:00"
    And I started ShowSteward
    When I answer "<answer>"
    Then the wheel "Forfeits" is as <whose> left it
    And Activity says "<activity>"
    When I close ShowSteward
    And ModMina opens "Waiting" in my mod view
    Then ModMina is told "<told>"

    Examples:
      | answer        | whose   | activity                                                            | told                                          |
      | Keep yours    | I       | You kept the wheel Forfeits as it was; ModMina's change wasn't made | Not made: MyChannel kept their own.           |
      | Use ModMina's | ModMina | You used ModMina's change to the wheel Forfeits                     | Made today at 20:00, when ShowSteward started |

  @core @modview/hers-then-mine-again
  Scenario: I use hers, and change my mind
    Given I started ShowSteward
    When I answer "Use ModMina's"
    Then the wheel "Forfeits" is as ModMina left it
    When I undo each of these
    Then the wheel "Forfeits" is as I left it

  @core @modview/hers-refused-once-gone
  Scenario: Too late to use hers
    Given I started ShowSteward
    When I take the mod view away from ModMina
    And I answer "Use ModMina's"
    Then I am told "ModMina's mod view has ended, so their change can't be made."
    And the wheel "Forfeits" is as I left it

  @screen @modview/not-asked-while-going-live @modview/the-question-shows-both @modview/choose-later-from-activity
  Scenario: The question waits until I have gone live, shows both, and can be put off
    When ShowSteward finds that they clash while I am going through "Go live"
    Then I am not asked anything
    When I finish going live
    Then I am asked "ModMina changed something you changed too"
    And the question shows both changes
    And I can press:
      | button        |
      | Keep yours    |
      | Use ModMina's |
      | Not now       |
    When I press "Not now"
    Then the page says "1 change from ModMina meets one of yours: the wheel Forfeits"
    When I press "Choose"
    Then I am asked "ModMina changed something you changed too"
    When I press the key "Esc"
    Then the page says "1 change from ModMina meets one of yours: the wheel Forfeits"
    And I can press "Choose"
