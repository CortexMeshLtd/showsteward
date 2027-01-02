Feature: Sounds wait while alerts are paused

  Background:
    Given I am live
    And my overlay is open in OBS
    And I have these sounds:
      | name   |
      | #one   |
      | #two   |
      | #three |
      | #four  |
      | #five  |

  @core @82/held-while-paused @sounds/take-one-out
  Scenario: Three sounds wait, a fourth is turned away, and a reward's always waits
    Given alerts are paused
    And "Most sounds waiting at once" is set to "3"
    And the sound "#five" has a channel point reward
    When these people chat:
      | who        | says   |
      | Kettle_Kat | #one   |
      | Kettle_Kat | #two   |
      | Kettle_Kat | #three |
      | Kettle_Kat | #four  |
    Then these are waiting, in turn:
      | who        | what   |
      | Kettle_Kat | #one   |
      | Kettle_Kat | #two   |
      | Kettle_Kat | #three |
    And Kettle_Kat's message is marked "turned away, queue full"
    And nothing is said in chat
    When Rookwood redeems "#five"
    Then these are waiting, in turn:
      | who        | what   |
      | Kettle_Kat | #one   |
      | Kettle_Kat | #two   |
      | Kettle_Kat | #three |
      | Rookwood   | #five  |
    When I take out "#one"
    And I let alerts play again
    Then viewers hear these, one after another:
      | what   |
      | #two   |
      | #three |
      | #five  |

  @core @sounds/never-played-given-back @sounds/take-out-gives-back
  Scenario Outline: A paid sound that never plays costs nothing: <what happens>
    Given alerts are paused
    And the sound "#one" costs 50 Coins
    And chatting earns nothing
    And Kettle_Kat has 80 Coins
    When Kettle_Kat says "#one" in chat
    Then Kettle_Kat has 30 Coins
    When <what happens>
    And I let alerts play again
    And 10 seconds pass
    Then the sound "#one" doesn't play
    And nothing is waiting
    And Kettle_Kat has 80 Coins

    Examples:
      | what happens                   |
      | I take out "#one"              |
      | I turn off the sound "#one"    |
      | I delete the sound "#one"      |
      | I press "Clear waiting alerts" |
      | OBS closes                     |

  @core @82/catch-up-gives-back
  Scenario: Catch up in one plays no held sounds, and gives back what they cost
    Given alerts are held
    And the sound "#one" costs 50 Coins
    And the sound "#two" has a channel point reward
    And chatting earns nothing
    And Kettle_Kat has 80 Coins
    When SubSam follows me
    And Kettle_Kat says "#one" in chat
    And Rookwood redeems "#two"
    And I press "Catch up in one"
    Then the catch-up alert plays
    And the sound "#one" doesn't play
    And the sound "#two" doesn't play
    And Activity says "2 held sounds weren't played"
    And Kettle_Kat has 80 Coins
    And Twitch is sent:
      | what                  | is                |
      | Rookwood's redemption | Points given back |

  @screen @sounds/waiting-in-turn
  Scenario: My dashboard shows what waits, and what taking each one out gives back
    Given these are waiting, in turn:
      | who        | what   | played from | paid       |
      | Kettle_Kat | #one   | Chat        | 50 Coins   |
      | Kettle_Kat | #two   | Its reward  | 500 points |
      | Rookwood   | #three | Chat        | Nothing    |
    When I open the dashboard
    Then the Activity panel says "3 sounds held"
    When I open "3 sounds held"
    Then the list "Waiting, in turn" has:
      | sound  | from                 |
      | #one   | Kettle_Kat           |
      | #two   | Kettle_Kat, a reward |
      | #three | Rookwood             |
    And I can press:
      | button                               |
      | Take #one out and give back 50 Coins |
      | Take #two out and refund it          |
      | Take #three out                      |
    When I take out "#one"
    Then I am told "#one taken out, and Kettle_Kat's 50 Coins given back"
    When I take out "#two"
    Then I am told "#two taken out, and Kettle_Kat's 500 points refunded"
    When I take out "#three"
    Then I am told "#three taken out of the queue"
