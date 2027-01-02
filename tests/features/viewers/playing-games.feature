Feature: Viewers play for their points

  Background:
    Given I am live, with every game on
    And chatting earns nothing

  @core @64/play-games-live
  Scenario Outline: A spin of the slots pays at once
    Given Kettle_Kat has 500 Coins
    And chance picks "<reels>" for "Slots"
    When Kettle_Kat says "!slots 100" in chat
    Then ShowSteward says "[ <reels> ] <says>" in chat
    And Kettle_Kat has <has> Coins

    Examples:
      | reels       | says                                       | has  |
      | 7️⃣ 7️⃣ 7️⃣ | JACKPOT! Kettle_Kat wins 2,000 Coins.      | 2400 |
      | 🔔 🔔 🔔    | Three the same! Kettle_Kat wins 500 Coins. | 900  |
      | 🍒 🍋 🍒    | Two the same. Kettle_Kat gets 200 Coins.   | 600  |
      | 🍒 🍋 🔔    | No luck this time, Kettle_Kat.             | 400  |

  @core @viewers/slots-too-soon @viewers/slots-refusal-said-once @viewers/slots-wait-is-each-viewers
  Scenario: Each viewer waits for their own reels, and hears a refusal once
    Given these people have Coins:
      | who        | has |
      | Kettle_Kat | 500 |
      | Rookwood   | 500 |
    And chance picks "🍒 🍋 🔔, 💎 ⭐ 🍋" for "Slots"
    When Kettle_Kat says "!slots 100" in chat
    And 10 seconds pass
    And Kettle_Kat says "!slots 100" in chat
    Then ShowSteward says "Kettle_Kat, the reels are still spinning. Try again in 20 seconds." in chat
    And Kettle_Kat has 400 Coins
    When Rookwood says "!slots 100" in chat
    Then Rookwood has 400 Coins
    When 30 seconds pass
    And Kettle_Kat says "!slots 5" in chat 2 times
    Then ShowSteward says "Kettle_Kat, bets are from 10 to 1,000 Coins." in chat
    When Rookwood says "!slots 5" in chat
    Then ShowSteward says "Rookwood, bets are from 10 to 1,000 Coins." in chat

  @core @viewers/slots-refused @viewers/duel-refused @viewers/heist-bet-refused
  Scenario Outline: A bet that can't be placed
    Given these people have Coins:
      | who        | has |
      | Kettle_Kat | 500 |
      | Rookwood   | 150 |
      | NewHere    | 0   |
    When <who> says "<says>" in chat
    Then ShowSteward says "<answer>" in chat
    And nobody's Coins change
    And no heist or duel is open

    Examples:
      | who        | says                | answer                                       |
      | Kettle_Kat | !slots 5            | Kettle_Kat, bets are from 10 to 1,000 Coins. |
      | Kettle_Kat | !slots 1001         | Kettle_Kat, bets are from 10 to 1,000 Coins. |
      | Kettle_Kat | !slots 600          | Kettle_Kat, you have 500 Coins.              |
      | NewHere    | !slots 100          | NewHere, you have 0 Coins.                   |
      | Kettle_Kat | !duel @Rookwood 5   | Kettle_Kat, bets are from 10 to 5,000 Coins. |
      | Kettle_Kat | !duel @Rookwood 600 | Kettle_Kat, you have 500 Coins.              |
      | Kettle_Kat | !duel @Rookwood 200 | Rookwood hasn't got 200 Coins to duel with.  |
      | Kettle_Kat | !heist 5            | Kettle_Kat, bets are from 10 to 5,000 Coins. |
      | Kettle_Kat | !heist 5001         | Kettle_Kat, bets are from 10 to 5,000 Coins. |
      | Kettle_Kat | !heist 2000         | Kettle_Kat, you have 500 Coins.              |

  @core @viewers/games-not-running
  Scenario Outline: When games don't run
    Given these people have Coins:
      | who        | has |
      | Kettle_Kat | 500 |
      | Rookwood   | 150 |
    And <state>
    When Kettle_Kat says "<says>" in chat
    Then nothing is said in chat
    And nobody's Coins change

    Examples:
      | state                  | says                |
      | "Slots" is off         | !slots 100          |
      | "Heist" is off         | !heist 100          |
      | "Duel" is off          | !duel @Rookwood 100 |
      | "Viewer points" is off | !slots 100          |
      | my stream has ended    | !slots 100          |

  @core @viewers/duel-asked @viewers/duel-accepted @viewers/duel-someone-else-accepts @viewers/duel-too-soon
  Scenario: A duel, from the challenge to the winner
    Given these people have Coins:
      | who        | has |
      | Kettle_Kat | 500 |
      | Rookwood   | 150 |
    And chance picks "Kettle_Kat" for "Duel"
    When Kettle_Kat says "!duel @Rookwood 100" in chat
    Then ShowSteward says "Kettle_Kat challenges Rookwood to a duel for 100 Coins! Rookwood, type !accept within 60 seconds." in chat
    When ModMina says "!accept" in chat
    Then nothing is said in chat
    And nobody's Coins change
    When Rookwood says "!accept" in chat
    Then ShowSteward says "Kettle_Kat wins the duel against Rookwood and takes 200 Coins!" in chat
    And these people have Coins:
      | who        | has |
      | Kettle_Kat | 600 |
      | Rookwood   | 50  |
    When Kettle_Kat says "!duel @Rookwood 50" in chat
    Then ShowSteward says "Kettle_Kat, you can duel again in 2 minutes." in chat
    And Kettle_Kat has 600 Coins

  @core @viewers/duel-not-answered @viewers/duel-spent-meanwhile
  Scenario: A duel nobody accepts, and one there are no Coins for any more
    Given these people have Coins:
      | who        | has |
      | Kettle_Kat | 500 |
      | Rookwood   | 150 |
    When Kettle_Kat says "!duel @Rookwood 100" in chat
    And 60 seconds pass
    Then ShowSteward says "Rookwood didn't answer Kettle_Kat's challenge. Nothing was taken." in chat
    And nobody's Coins change
    When 2 minutes pass
    And Kettle_Kat says "!duel @Rookwood 100" in chat
    And I set Kettle_Kat's Coins to 50
    And Rookwood says "!accept" in chat
    Then ShowSteward says "Kettle_Kat, you have 50 Coins." in chat
    And these people have Coins:
      | who        | has |
      | Kettle_Kat | 50  |
      | Rookwood   | 150 |

  @core @viewers/duel-one-at-a-time
  Scenario: A second challenge while the first is still open
    Given I changed the game "Duel" to have:
      | what                  | is |
      | Seconds between duels | 0  |
    And these people have Coins:
      | who        | has |
      | Kettle_Kat | 500 |
      | Rookwood   | 500 |
      | SubSam     | 500 |
    When Kettle_Kat says "!duel @Rookwood 100" in chat
    Then ShowSteward says "Kettle_Kat challenges Rookwood to a duel for 100 Coins! Rookwood, type !accept within 60 seconds." in chat
    When Kettle_Kat says "!duel @SubSam 100" in chat
    Then nothing is said in chat
    When Rookwood says "!accept" in chat
    And Kettle_Kat says "!duel @SubSam 100" in chat
    Then ShowSteward says "Kettle_Kat challenges SubSam to a duel for 100 Coins! SubSam, type !accept within 60 seconds." in chat

  @core @viewers/heist-starts @viewers/heist-joined @viewers/heist-join-refused @viewers/heist-result @viewers/heist-too-soon
  Scenario: A heist, from the plan to the next one
    Given "Heist card" is in the layout on air
    And these people have Coins:
      | who        | has  |
      | Kettle_Kat | 1000 |
      | Rookwood   | 1000 |
      | SubSam     | 1000 |
    And chance picks "Kettle_Kat" for "Heist"
    When Kettle_Kat says "!heist 100" in chat
    Then ShowSteward says "Kettle_Kat is planning a heist on the bank! Type !heist and an amount to join. 60 seconds to get a crew together." in chat
    When these people chat:
      | who        | says       |
      | Rookwood   | !heist 100 |
      | Kettle_Kat | !heist 100 |
    Then ShowSteward says "Rookwood is in, with 100 Coins." in chat
    And on stream, "Heist card" has:
      | crew       | put in |
      | Rookwood   | 100    |
      | Kettle_Kat | 100    |
    When 60 seconds pass
    And SubSam says "!heist 100" in chat
    Then ShowSteward says "The crew of 2 heads for the vault..." in chat
    When 3 seconds pass
    Then ShowSteward says "Kettle_Kat (200) got away with 200 Coins! Off in the getaway van. Caught by the guards: Rookwood." in chat
    And these people have Coins:
      | who        | has  |
      | Kettle_Kat | 1100 |
      | Rookwood   | 900  |
      | SubSam     | 1000 |
    When 1 minute passes
    And SubSam says "!heist 100" in chat
    Then ShowSteward says "The bank is still on alert. Next heist in 9 minutes." in chat
    And SubSam has 1000 Coins

  @core @viewers/heist-crew-chance
  Scenario Outline: A bigger crew has a better chance
    Given <crew> people are in a heist
    When the crew goes in
    Then each of them has a chance of <chance> in 10 to get away

    Examples:
      | crew | chance |
      | 1    | 4      |
      | 4    | 4      |
      | 5    | 5      |
      | 9    | 5      |
      | 10   | 6      |

  @core @viewers/heist-who-starts @viewers/heist-anyone-joins
  Scenario Outline: A heist only subscribers can start, and anybody can join
    Given "Who can start one" is set to "Subs"
    And these people have Coins:
      | who        | has  |
      | Kettle_Kat | 1000 |
      | <who>      | 1000 |
    When Kettle_Kat says "!heist 100" in chat
    Then nothing is said in chat
    And nobody's Coins change
    When <who> says "!heist 100" in chat
    And Kettle_Kat says "!heist 100" in chat
    Then ShowSteward says "Kettle_Kat is in, with 100 Coins." in chat
    And these people have Coins:
      | who        | has |
      | Kettle_Kat | 900 |
      | <who>      | 900 |

    Examples:
      | who     |
      | SubSam  |
      | VipVera |
      | ModMina |

  @core @viewers/heist-closed-halfway
  Scenario Outline: A heist that can't end gives every bet back
    Given these people have Coins:
      | who        | has  |
      | Kettle_Kat | 1000 |
      | Rookwood   | 1000 |
    When these people chat:
      | who        | says       |
      | Kettle_Kat | !heist 100 |
      | Rookwood   | !heist 100 |
    And <stops>
    And 60 seconds pass
    And <back>
    Then these people have Coins:
      | who        | has  |
      | Kettle_Kat | 1000 |
      | Rookwood   | 1000 |

    Examples:
      | stops               | back                |
      | I close ShowSteward | I start ShowSteward |
      | ShowSteward crashes | I start ShowSteward |

  @core @viewers/heist-big-win-alert
  Scenario Outline: A big heist gets its alert once the result has gone
    Given "Heist card" is in the layout on air
    And a crew is about to win <won> Coins in a heist
    When the crew's result shows on stream
    Then no alert plays
    When the crew's result has gone from the stream
    Then <alert>

    Examples:
      | won  | alert                     |
      | 4999 | no alert plays            |
      | 5000 | the big heist alert plays |

  @core @viewers/heist-other-channel
  Scenario: Signing in to another channel during a heist
    Given I signed in to Twitch as "MyChannel"
    And Kettle_Kat has 1000 Coins
    When Kettle_Kat says "!heist 100" in chat
    And I sign in to Twitch as "OtherStreamer"
    And 60 seconds pass
    Then Kettle_Kat has 0 Coins
    When I sign in to Twitch as "MyChannel"
    Then Kettle_Kat has 1000 Coins
