Feature: Viewers use their points in chat

  Background:
    Given I am not live

  @core @viewers/points-balance-in-chat @viewers/points-give @viewers/points-give-myself @viewers/points-give-to-newcomer
  Scenario: Asking how many I have, and giving some away
    Given these people have Coins:
      | who        | has |
      | Kettle_Kat | 50  |
      | Rookwood   | 80  |
    When Kettle_Kat says "!points" in chat
    Then ShowSteward says "Kettle_Kat has 50 Coins, 2nd of 2." in chat
    When Kettle_Kat says "!give @Rookwood 20" in chat
    Then ShowSteward says "Kettle_Kat gave Rookwood 20 Coins." in chat
    When Kettle_Kat says "!give @Kettle_Kat 5" in chat
    Then nothing is said in chat
    When Kettle_Kat says "!give @NewHere 5" in chat
    Then these people have Coins:
      | who        | has |
      | Kettle_Kat | 25  |
      | Rookwood   | 100 |
      | NewHere    | 5   |

  @core @viewers/points-none-yet @viewers/points-asked-again
  Scenario: Asking before earning any, over and over
    When NewHere says "!points" in chat
    Then ShowSteward says "NewHere has no Coins yet. They come with watching while I'm live." in chat
    When 5 seconds pass
    And these people chat:
      | who      | says    |
      | NewHere  | !points |
      | Rookwood | !points |
    Then ShowSteward answers only Rookwood

  @core @viewers/points-give-refused @viewers/points-give-twitch-away
  Scenario Outline: A gift that can't be made
    Given these people have Coins:
      | who        | has |
      | Kettle_Kat | 30  |
      | Rookwood   | 80  |
    And Twitch <twitch>
    When Kettle_Kat says "<says>" in chat
    Then ShowSteward says "<answer>" in chat
    And nobody's Coins change

    Examples:
      | twitch                         | says                 | answer                                                                               |
      | is connected                   | !give @Rookwood 500  | Kettle_Kat, you have 30 Coins, not enough to give 500.                               |
      | is connected                   | !give                | Kettle_Kat, type !give @name and an amount.                                          |
      | is connected                   | !give @nobody_here 5 | Kettle_Kat, there's nobody on Twitch called nobody_here.                             |
      | doesn't answer who somebody is | !give @NewHere 5     | Kettle_Kat, Twitch couldn't be asked who NewHere is just now. Try again in a minute. |

  @core @viewers/points-mod-changes @viewers/points-viewer-cant-change
  Scenario: A moderator changes someone's Coins, and a viewer can't
    Given Kettle_Kat has 50 Coins
    When Kettle_Kat says "!addpoints @Kettle_Kat 1000" in chat
    Then nothing is said in chat
    And Kettle_Kat has 50 Coins
    When ModMina says "!addpoints @Kettle_Kat 100" in chat
    Then ShowSteward says "ModMina gave Kettle_Kat 100 Coins." in chat
    When ModMina says "!removepoints @Kettle_Kat 20" in chat
    Then ShowSteward says "ModMina took 20 Coins from Kettle_Kat." in chat
    When ModMina says "!setpoints @Kettle_Kat 500" in chat
    Then ShowSteward says "ModMina set Kettle_Kat's Coins to 500." in chat
    When ModMina says "!setpoints @Kettle_Kat 0" in chat
    Then ShowSteward says "ModMina set Kettle_Kat's Coins to 0." in chat
    And Kettle_Kat has 0 Coins
    And Activity has:
      | line                                  | note          |
      | ModMina set Kettle_Kat's Coins to 0   | They have 0   |
      | ModMina set Kettle_Kat's Coins to 500 | They have 500 |
      | ModMina took 20 Coins from Kettle_Kat | They have 130 |
      | ModMina gave Kettle_Kat 100 Coins     | They have 150 |

  @core @viewers/points-off-is-silent
  Scenario: The commands while viewer points are off
    Given Kettle_Kat has 50 Coins
    And "Viewer points" is off
    When these people chat:
      | who        | says                       |
      | Kettle_Kat | !points                    |
      | ModMina    | !addpoints @Kettle_Kat 100 |
    Then nothing is said in chat
    And nobody's Coins change

  @core @viewers/points-commands-changed @viewers/points-own-line @viewers/points-empty-line
  Scenario: Commands and lines I changed
    Given I changed how the points commands work to:
      | command  | name       | who can use it | switched | says                         |
      | How many | !coins     | Everyone       | on       | {user}: {balance} {currency} |
      | Give     | !give      | Followers      | on       |                              |
      | Set      | !setpoints | Mods           | off      |                              |
    And Rookwood followed me
    And these people have Coins:
      | who        | has |
      | Kettle_Kat | 50  |
      | Rookwood   | 80  |
    When Kettle_Kat says "!coins" in chat
    Then ShowSteward says "Kettle_Kat: 50 Coins" in chat
    When these people chat:
      | who        | says                     |
      | Kettle_Kat | !points                  |
      | Kettle_Kat | !give @Rookwood 20       |
      | ModMina    | !setpoints @Kettle_Kat 0 |
    Then nothing is said in chat
    And nobody's Coins change
    When Rookwood says "!give @Kettle_Kat 20" in chat
    Then Kettle_Kat has 70 Coins
    And nothing is said in chat

  @screen @64/points-commands
  Scenario: Changing the commands on their page
    Given I am on the Viewer points page
    When I type "!coins" in "Name of the points command"
    And I choose "Followers" for "Who can use !give"
    And I turn off "!setpoints"
    And I go to another page and come back
    Then "Name of the points command" has the words "!coins"
    And "Who can use !give" is set to "Followers"
    And "!setpoints" is off

  @screen @viewers/points-word-not-possible
  Scenario Outline: A command word I can't use
    Given I am on the Viewer points page
    When I type "<word>" in "Name of the points command"
    And I press the key "Enter"
    Then I am told "<why>"
    And "Name of the points command" is saved as "!points"

    Examples:
      | word     | why                                            |
      | !give    | !give is already this currency's give command. |
      | !slots   | !slots is a game's command.                    |
      | my coins | Use letters, digits or _, with no spaces.      |

  @screen @viewers/points-change-a-line @viewers/points-line-put-back @viewers/game-own-line @viewers/game-line-put-back
  Scenario Outline: Writing one of the lines myself, and going back to the ready-made one
    Given I am on the <page> page
    When I press "<lines>"
    And I type "Look: " in "<line>"
    And I press "<word>" on "<line>"
    Then "<line>" has the words "Look: {<word>}"
    And "<line>" says "Changed"
    When I press "Put back the ready-made line" on "<line>"
    Then "<line>" says "<ready>"
    And "<line>" doesn't say "Changed"

    Examples:
      | page          | lines                | line                        | word    | ready                                     |
      | Viewer points | Change what they say | Someone checks their points | place   | {user} has {balance} {currency}           |
      | Games         | Heist settings       | Who got away                | winners | {winners} got away with {won} {currency}! |
