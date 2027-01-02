Feature: Running giveaways with rules, hotkeys and decks

  @core @85/deck-and-hotkey
  Scenario: A whole giveaway from a hotkey and a deck
    Given I have the giveaway "Elden Ring key"
    And chance picks "Kettle_Kat" for "the draw"
    When I press my hotkey "Run Elden Ring key"
    Then the giveaway "Elden Ring key" is open
    When Kettle_Kat says "!join" in chat
    And Rookwood says "!join" in chat
    And I press "Close entries"
    Then the giveaway "Elden Ring key" is closed
    When I press "Draw a winner"
    And the draw lands on Kettle_Kat
    And I press "Draw again"
    And the draw lands
    Then Rookwood is drawn
    When I press "Accept the winner"
    Then Rookwood won the giveaway "Elden Ring key"

  @screen @viewers/giveaway-deck-buttons
  Scenario: What a deck button can do with giveaways
    Given I have the giveaway "Elden Ring key"
    When I open the Deck layout page
    Then the list "Giveaways" has:
      | action                   |
      | Run Elden Ring key       |
      | Close entries            |
      | Draw a winner            |
      | Accept the winner        |
      | Draw again               |
      | Pick someone in chat now |
      | Start a Coins raffle     |

  @screen @viewers/giveaway-rule-choices
  Scenario: What a rule can do with giveaways
    Given I have a new rule open
    When I press "Add a trigger"
    Then the list "Giveaways" has:
      | choice                        |
      | A giveaway opens              |
      | Someone enters a giveaway     |
      | A giveaway's entries close    |
      | A giveaway winner is drawn    |
      | A giveaway winner is accepted |
      | A giveaway is cancelled       |
    When I press the key "Esc"
    And I press "Add a step"
    Then the list "Giveaways" has:
      | choice                 |
      | Run a giveaway         |
      | Close giveaway entries |
      | Draw a giveaway winner |
      | Start a Coins raffle   |

  @by-hand @to-build @viewers/giveaway-real-deck
  Scenario: A whole giveaway from a real hotkey and a real deck
    Given I have the giveaway "Elden Ring key"
    And another program is in front
    When I press my hotkey "Run Elden Ring key"
    And I press "Close entries"
    And I press "Draw a winner"
    And I press "Accept the winner"
    Then each does what the button on the Giveaway panel does

  @core @85/giveaway-rules
  Scenario: Rules that start as a giveaway goes on
    Given I have the giveaway "Elden Ring key", with:
      | what           | is                   |
      | Opening        | Type !join for a key |
      | Entries closed | No more names        |
      | The winner     | {winner} wins it     |
      | Accepted       | Well done            |
    And I have these rules:
      | starts on                     | says in chat     |
      | A giveaway opens              | It is open       |
      | Someone enters a giveaway     | Somebody is in   |
      | A giveaway's entries close    | It is closed     |
      | A giveaway winner is drawn    | We have a winner |
      | A giveaway winner is accepted | That was it      |
    When I run the giveaway "Elden Ring key"
    Then ShowSteward says "It is open" in chat
    When Kettle_Kat says "!join" in chat
    Then ShowSteward says "Somebody is in" in chat
    When I press "Close entries"
    Then ShowSteward says "It is closed" in chat
    When I press "Draw a winner"
    And the draw lands
    Then ShowSteward says "We have a winner" in chat
    When I press "Accept the winner"
    Then ShowSteward says "That was it" in chat

  @core @viewers/giveaway-rule-steps
  Scenario: Rules that run a giveaway and a raffle
    Given I am live
    And "Raffle" is on
    And I have the giveaway "Elden Ring key", with:
      | what      | is           |
      | Cancelled | No key today |
    And I have these rules:
      | name       | starts on               | does                           |
      | Open       | my hotkey               | Run a giveaway: Elden Ring key |
      | Close      | my hotkey               | Close giveaway entries         |
      | Draw       | my hotkey               | Draw a giveaway winner         |
      | Raffle     | my hotkey               | Start a Coins raffle           |
      | Called off | A giveaway is cancelled | says "Sorry!" in chat          |
    When I press my hotkey "Open"
    And Kettle_Kat says "!join" in chat
    Then Kettle_Kat is in the giveaway
    When I press my hotkey "Close"
    Then the giveaway "Elden Ring key" is closed
    When I press my hotkey "Draw"
    And the draw lands
    Then Kettle_Kat is drawn
    When I press "Cancel the giveaway"
    Then ShowSteward says "Sorry!" in chat
    When I press my hotkey "Raffle"
    Then a Coins raffle is open

  @core @viewers/giveaway-rule-in-a-try-out
  Scenario: Trying a giveaway runs its rules as a test
    Given I have the giveaway "Elden Ring key"
    And I have these rules:
      | name   | starts on                  | says in chat     |
      | Winner | A giveaway winner is drawn | We have a winner |
    When I press "Try it with pretend entrants"
    And I press "Draw a winner"
    And the draw lands
    Then the rule's run says 'Test run: shown in the chat log only: "We have a winner"'
    And nothing is said in chat

  @core @viewers/giveaway-rule-deleted @viewers/giveaway-rule-tested
  Scenario: Testing a rule that runs a giveaway, and deleting its giveaway
    Given I have the giveaway "Elden Ring key"
    And I have the rule "Open", with:
      | what | is                             |
      | Does | Run a giveaway: Elden Ring key |
    When I test the rule "Open"
    Then I am told "Test run: would open Elden Ring key."
    And the giveaway "Elden Ring key" isn't running
    When I delete the giveaway "Elden Ring key"
    Then the step of the rule "Open" says "The giveaway it runs has been deleted. Choose another giveaway."
