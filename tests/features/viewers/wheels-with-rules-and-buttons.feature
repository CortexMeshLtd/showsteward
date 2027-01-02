Feature: Spinning a wheel with rules, hotkeys and decks

  @core @58/wheel-rules @viewers/wheel-rule-follows-rename @viewers/wheel-rule-wheel-deleted
  Scenario: Rules that spin a wheel and speak for it
    Given I have the wheel "Forfeits"
    And I have these rules:
      | name | starts on       | does                                      |
      | Spin | A new follower  | Spin a wheel: Forfeits                    |
      | Say  | The wheel lands | says "{wheel} landed on {result}" in chat |
    And chance picks "No armour" for "Forfeits"
    When Kettle_Kat follows me
    And the wheel "Forfeits" lands on "No armour"
    Then ShowSteward says "Forfeits landed on No armour" in chat
    And Activity says "Kettle_Kat spun Forfeits: No armour"
    When I rename the wheel "Forfeits" to "Dares"
    And I make the wheel "Forfeits"
    And Rookwood follows me
    And 1 minute passes
    Then the wheel "Dares" spins 2 times
    And the wheel "Forfeits" doesn't spin
    When I delete the wheel "Dares"
    Then the step of the rule "Spin" says "The wheel it spins has been deleted. Choose another wheel."

  @core @viewers/wheel-rule-tested
  Scenario: Testing a rule that spins a wheel
    Given "Wheel" is in the layout on air
    And I have the wheel "Forfeits", with:
      | what                                    | is |
      | Say it in chat                          | on |
      | Take that choice off until you reset it | on |
    And I have the rule "Spin", with:
      | what | is                     |
      | Does | Spin a wheel: Forfeits |
    When I test the rule "Spin"
    Then a wheel marked "Test" has shown on stream
    And nothing is said in chat
    And the wheel "Forfeits" is as I left it

  @core @viewers/wheel-rule-no-loop
  Scenario: A wheel that spins itself again does it once
    Given "Wheel" is in the layout on air
    And I have the wheel "Forfeits"
    And I have the rule "Again", with:
      | what      | is                     |
      | Starts on | The wheel lands        |
      | Does      | Spin a wheel: Forfeits |
    When I press "Spin Forfeits"
    And 5 minutes pass
    Then the wheel "Forfeits" spins 2 times

  @core @58/hotkey-and-decks @viewers/wheel-button-deleted
  Scenario Outline: A button for the wheel, and one whose wheel I deleted
    Given I have the wheel "Forfeits"
    When I press "Spin Forfeits" on <what has the button>
    Then the wheel "Forfeits" spins 1 time
    When I delete the wheel "Forfeits"
    And I press "Spin Forfeits" on <what has the button>
    Then I am told "This wheel has been deleted."
    And the wheel "Forfeits" spins 1 time

    Examples:
      | what has the button |
      | my keyboard         |
      | my phone            |
      | my Stream Deck      |

  @by-hand @to-build @viewers/wheel-real-deck
  Scenario: Spinning a wheel with real buttons
    Given another program is in front
    And my hotkey, my phone's web deck and my Stream Deck each spin the wheel "Forfeits"
    When I press each of them
    Then the wheel spins on stream each time
