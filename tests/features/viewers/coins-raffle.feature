Feature: The Coins raffle

  @core @85/live-coins-raffle @viewers/raffle-who-joins
  Scenario: A raffle from start to finish, and another too soon
    Given I am live
    And chatting earns nothing
    And I changed the game "Raffle" to have:
      | what     | is     |
      | Switched | on     |
      | Winners  | 1 in 1 |
    And chance picks "Kettle_Kat, Rookwood, SubSam" for "Raffle"
    When I press "Start a Coins raffle"
    Then ShowSteward says "A raffle for 1,000 Coins! Type !join in the next 30 seconds to join. Free to enter." in chat
    When these people chat:
      | who            | says  |
      | Kettle_Kat     | !join |
      | Rookwood       | !join |
      | SubSam         | !join |
      | Kettle_Kat     | !join |
      | Nightbot       | !join |
      | my own account | !join |
    And 30 seconds pass
    Then ShowSteward says "Kettle_Kat, Rookwood and SubSam won 333 Coins each!" in chat
    And these people have Coins:
      | who        | has |
      | Kettle_Kat | 333 |
      | Rookwood   | 333 |
      | SubSam     | 333 |
    And Activity says "Raffle started by you: 1,000 Coins, 3 joined, 3 won 333 each"
    When ModMina says "!raffle" in chat
    Then ShowSteward says "The next raffle can start in 5 minutes." in chat
    And no Coins raffle is open

  @core @viewers/raffle-one-winner
  Scenario: Somebody who wins alone has it all, and not "each"
    Given I am live
    And chatting earns nothing
    And I changed the game "Raffle" to have:
      | what     | is |
      | Switched | on |
    When I press "Start a Coins raffle"
    And Kettle_Kat says "!join" in chat
    And 30 seconds pass
    Then ShowSteward says "Kettle_Kat won 1,000 Coins!" in chat
    And Activity says "1 joined, 1 won 1,000"
    And Activity doesn't say "each"

  @core @viewers/raffle-who-starts
  Scenario Outline: Who can start one from chat, and for how much
    Given I am live
    And I changed the game "Raffle" to have:
      | what                        | is        |
      | Switched                    | on        |
      | Who can start one from chat | <allowed> |
      | Largest pot                 | 10000     |
    When <who> says "<says>" in chat
    Then <answer>

    Examples:
      | allowed  | who        | says            | answer                                                                                                          |
      | Mods     | ModMina    | !raffle 5000 30 | ShowSteward says "A raffle for 5,000 Coins! Type !join in the next 30 seconds to join. Free to enter." in chat  |
      | Mods     | ModMina    | !raffle 50000   | ShowSteward says "A raffle for 10,000 Coins! Type !join in the next 30 seconds to join. Free to enter." in chat |
      | Mods     | Kettle_Kat | !raffle 5000 30 | nothing is said in chat                                                                                         |
      | Only you | ModMina    | !raffle 5000 30 | nothing is said in chat                                                                                         |

  @core @viewers/raffle-how-many-win
  Scenario Outline: How many win, and how much each
    Given I changed the game "Raffle" to have:
      | what    | is                                |
      | Pot     | <pot>                             |
      | Winners | <winners>, at least 1, at most 10 |
    And a Coins raffle is open
    When <joined> people say "!join" in chat
    And 30 seconds pass
    Then Activity says "<activity>"

    Examples:
      | pot  | winners | joined | activity                    |
      | 1000 | 1 in 4  | 1      | 1 joined, 1 won 1,000       |
      | 1000 | 1 in 4  | 3      | 3 joined, 1 won 1,000       |
      | 1000 | 1 in 4  | 20     | 20 joined, 5 won 200 each   |
      | 1000 | 1 in 4  | 100    | 100 joined, 10 won 100 each |
      | 2    | 1 in 1  | 3      | 3 joined, 2 won 1 each      |

  @core @viewers/raffle-called-off
  Scenario Outline: A raffle that can't pay anybody
    Given a Coins raffle is open
    And 3 people said "!join" in chat
    When <what>
    And 30 seconds pass
    And <then>
    Then nobody's Coins change
    And Activity says "ended with no winners: <why>"
    And Activity doesn't say "won"

    Examples:
      | what                                   | then                               | why                                  |
      | I turn off "Viewer points"             | I turn on "Viewer points"          | viewer points were switched off      |
      | I sign in to Twitch as "OtherStreamer" | I sign in to Twitch as "MyChannel" | another Twitch channel was signed in |
      | I close ShowSteward                    | I start ShowSteward                | ShowSteward closed                   |

  @core @viewers/raffle-cant-start
  Scenario Outline: When I can't start one
    Given I am live
    And "Raffle" is on
    And <state>
    When I press "Start a Coins raffle"
    Then I am told "<why>"
    And nothing is said in chat

    Examples:
      | state                  | why                                                      |
      | "Raffle" is off        | The Coins raffle is switched off. Switch it on in Games. |
      | "Viewer points" is off | Viewer points are off. Switch them on to run a raffle.   |
      | I am not live          | A raffle runs only while you're live.                    |
      | a Coins raffle is open | A raffle is already running.                             |

  @core @85/one-at-a-time @viewers/raffle-nobody-joined @viewers/raffle-mod-during-giveaway
  Scenario: A giveaway and a raffle are never open together
    Given I am live
    And "Raffle" is on
    And the giveaway "Elden Ring key" is open
    When I press "Start a Coins raffle"
    Then I am told "A giveaway is open. Start the raffle once it's done."
    When ModMina says "!raffle" in chat
    Then ShowSteward says "A giveaway is open. The raffle can wait until it's done." in chat
    And no Coins raffle is open
    When I press "Cancel the giveaway"
    And I press "Start a Coins raffle"
    And I run the giveaway "Elden Ring key"
    Then I am told "A Coins raffle is running. Run the giveaway once it has ended."
    And a Coins raffle is open
    When 30 seconds pass
    Then ShowSteward says "Nobody joined the raffle. Maybe next time!" in chat

  @core @85/rehearsal-raffle-pretend @viewers/raffle-rehearsal-ends
  Scenario: A rehearsal's raffle is pretend, and ends with it
    Given "Raffle" is on
    And I started a rehearsal
    When I press "Start a Coins raffle"
    And 10 seconds pass
    Then pretend people have joined the raffle
    And nothing is said in chat
    When I end the rehearsal
    Then Activity says "ended with no winners: the rehearsal ended"
    And nothing is said in chat
    And nobody's Coins change
    When my stream starts
    And I press "Start a Coins raffle"
    Then ShowSteward says "A raffle for 1,000 Coins! Type !join in the next 30 seconds to join. Free to enter." in chat

  @core @viewers/raffle-rehearsal-over
  Scenario: A whole raffle in a rehearsal pays nobody, and my stream's first needn't wait for it
    Given "Raffle" is on
    And I started a rehearsal
    When I press "Start a Coins raffle"
    And 30 seconds pass
    Then Activity says "Raffle started by you: 1,000 Coins"
    And no Coins raffle is open
    And nobody's Coins change
    And nothing is said in chat
    When I end the rehearsal
    And my stream starts
    And I press "Start a Coins raffle"
    Then ShowSteward says "A raffle for 1,000 Coins! Type !join in the next 30 seconds to join. Free to enter." in chat

  @screen @85/raffle-is-fourth-game @viewers/raffle-settings-in-words
  Scenario: The raffle's settings, from a new copy
    Given I have just installed ShowSteward
    When I open the Games page
    And I press "Raffle settings"
    Then my settings are:
      | setting                 | is     |
      | Raffle                  | off    |
      | Pot                     | 1,000  |
      | Largest pot             | 10,000 |
      | Seconds open            | 30     |
      | Minutes between raffles | 5      |
      | Who can start a raffle  | Mods   |
      | One winner in           | 4      |
      | Most winners            | 10     |
    When I type "2000" in "Pot"
    And I press the key "Enter"
    Then the page says "With 20 joining and a pot of 2,000, 5 win 400 Coins each."
    When I type "10001" in "Pot"
    And I press the key "Enter"
    Then I am told "The pot can't be more than the largest pot."
    And "Pot" is saved as "2000"

  @screen @viewers/raffle-rehearsal-on-panel @viewers/giveaway-run-greyed-in-raffle
  Scenario: A raffle on the Giveaway panel
    Given I have the giveaway "Elden Ring key"
    And the Giveaway panel is on my dashboard
    And a rehearsal's raffle for 1000 Coins has 12 people in it and 18 seconds left
    When I open the dashboard
    Then the Giveaway panel says:
      | words                                                                        |
      | Pretend Coins raffle for 1,000: 12 joined, 0:18 left                         |
      | A rehearsal: pretend viewers, no Coins move and nothing goes to Twitch chat. |
    And I can't press "Run", as "A Coins raffle is running. Run a giveaway once it has ended."
    When I open the Giveaways page
    Then I can't press "Run", as "A Coins raffle is running. Run the giveaway once it has ended."
