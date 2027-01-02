Feature: Who can enter a giveaway, and what they pay

  @core @85/kept-out-with-reasons
  Scenario Outline: Let in, or kept out with the reason
    Given I am live
    And <state>
    And the giveaway "Elden Ring key" is running, with:
      | what      | is   |
      | <setting> | <is> |
    When Kettle_Kat says "!join" in chat
    Then the giveaway lists Kettle_Kat as "<listed>"
    And nothing is said in chat

    Examples:
      | setting                                 | is                             | state                                        | listed                               |
      | Who                                     | Followers                      | Kettle_Kat doesn't follow me                 | not let in: doesn't follow           |
      | Who                                     | Followers, for at least 7 days | Kettle_Kat followed me 2 days ago            | not let in: follows 2 days           |
      | Who                                     | Followers, for at least 7 days | Kettle_Kat followed me 7 days ago            | !join                                |
      | Twitch account at least                 | 30 days                        | Kettle_Kat's account is 3 days old           | not let in: account 3 days old       |
      | Twitch account at least                 | 30 days                        | Kettle_Kat's account is 30 days old          | !join                                |
      | Watched at least                        | 10 minutes                     | Kettle_Kat has watched for 5 minutes         | not let in: watched 5 minutes        |
      | Watched at least                        | 10 minutes                     | Kettle_Kat has watched for 10 minutes        | !join                                |
      | Who                                     | Only…: Mods, VIPs              | Kettle_Kat followed me                       | not let in: not one of who can enter |
      | Who                                     | Only…: Mods, VIPs              | Kettle_Kat is a VIP                          | !join                                |
      | Who                                     | Only…: Friend                  | Kettle_Kat has the role "Friend"             | !join                                |
      | Leave out past winners of this giveaway | on                             | Kettle_Kat won the giveaway "Elden Ring key" | not let in: won this giveaway before |
      | Leave out past winners of this giveaway | off                            | Kettle_Kat won the giveaway "Elden Ring key" | !join                                |

  @core @viewers/giveaway-twitch-cant-say
  Scenario Outline: Nobody is kept out for what can't be known
    Given <state>
    And the giveaway "Elden Ring key" is running, with:
      | what      | is   |
      | <setting> | <is> |
    When Kettle_Kat says "!join" in chat
    Then Kettle_Kat is in the giveaway

    Examples:
      | state                                               | setting          | is         |
      | I am not live                                       | Watched at least | 10 minutes |
      | Twitch doesn't answer whether Kettle_Kat follows me | Who              | Followers  |

  @core @viewers/giveaway-entry-replies @viewers/giveaway-checked-once
  Scenario: Telling people whether they are in, and checking them only once
    Given Kettle_Kat followed me
    And the giveaway "Elden Ring key" is running, with:
      | what                                            | is        |
      | Who                                             | Followers |
      | Tell people in chat when they're in, or why not | on        |
    When Kettle_Kat says "!join" in chat
    Then ShowSteward says "@Kettle_Kat you're in!" in chat
    When Rookwood says "!join" in chat
    Then ShowSteward says "@Rookwood this one is for followers." in chat
    When Rookwood says "!join" in chat
    Then nothing is said in chat
    When Kettle_Kat stops following me
    Then Kettle_Kat is in the giveaway
    When I press "Close entries"
    And SubSam says "!join" in chat
    Then these people are in the giveaway:
      | who        |
      | Kettle_Kat |

  @core @viewers/giveaway-ways-in
  Scenario: One entry each, whichever way they come in
    Given the giveaway "Elden Ring key" is running, with:
      | what                         | is                 |
      | A chat command               | !join              |
      | A channel point reward       | Enter the giveaway |
      | A word anywhere in a message | lantern            |
    When these people chat:
      | who        | says               |
      | VipVera    | lanterns are nice  |
      | Kettle_Kat | is it LANTERN time |
      | Rookwood   | lantern!           |
      | SubSam     | !join              |
    Then these people are in the giveaway:
      | who        |
      | SubSam     |
      | Rookwood   |
      | Kettle_Kat |
    When these people chat:
      | who    | says               |
      | SubSam | !join              |
      | SubSam | is it lantern time |
    And SubSam redeems "Enter the giveaway"
    Then 3 people are in the giveaway

  @core @viewers/giveaway-never-enters
  Scenario Outline: Those who are always left out
    Given I am live
    And the giveaway "Elden Ring key" is running, with:
      | what             | is       |
      | Who never enters | Rookwood |
    When <who> says "!join" in chat
    Then the giveaway lists <who> as "not let in: always left out"
    And 0 people are in the giveaway

    Examples:
      | who            |
      | my own account |
      | Nightbot       |
      | StreamElements |
      | Rookwood       |

  @core @viewers/giveaway-bot-account-never-enters
  Scenario: The account ShowSteward talks from is always left out
    Given I connected my bot account "StreamBot"
    And I am live
    And the giveaway "Elden Ring key" is open
    When these people chat:
      | who            | says  |
      | my bot account | !join |
    Then the giveaway lists StreamBot as "not let in: always left out"
    And 0 people are in the giveaway

  @core @viewers/giveaway-shared-chat
  Scenario Outline: Viewers from another channel in a shared chat
    Given I share my chat with OtherStreamer
    And "Let viewers from the other channels enter" is <switch>
    And the giveaway "Elden Ring key" is open
    When Kettle_Kat says "!join" in OtherStreamer's chat
    Then the giveaway lists Kettle_Kat as "<listed>"

    Examples:
      | switch | listed                           |
      | off    | not let in: from another channel |
      | on     | !join                            |

  @core @85/coins-price-taken
  Scenario Outline: Paying to enter, once, and only when let in
    Given Kettle_Kat followed me
    And the giveaway "Elden Ring key" is running, with:
      | what                 | is        |
      | Entering costs Coins | 100       |
      | Who                  | Followers |
    And <who> has <had> Coins
    When <who> says "!join" in chat
    Then the giveaway lists <who> as "<listed>"
    And <who> has <left> Coins
    When <who> says "!join" in chat
    Then <who> has <left> Coins

    Examples:
      | who        | had | listed                          | left |
      | Kettle_Kat | 500 | !join                           | 400  |
      | Kettle_Kat | 100 | !join                           | 0    |
      | Kettle_Kat | 99  | not let in: can't pay 100 Coins | 99   |
      | Rookwood   | 500 | not let in: doesn't follow      | 500  |

  @core @85/real-channel-point-reward @viewers/giveaway-reward-marked-done
  Scenario: Entering with channel points, from opening to the end
    Given I have the giveaway "Elden Ring key", with:
      | what                   | is                 |
      | A channel point reward | Enter the giveaway |
      | Who                    | Followers          |
    And Kettle_Kat followed me
    And Rookwood followed me
    When I run the giveaway "Elden Ring key"
    Then on Twitch, "Enter the giveaway" is "there to redeem"
    When Kettle_Kat redeems "Enter the giveaway"
    And Rookwood redeems "Enter the giveaway"
    Then on Twitch, Kettle_Kat's "Enter the giveaway" is "waiting"
    When I press "Close entries"
    Then on Twitch, "Enter the giveaway" is "paused"
    When I press "Open again"
    Then on Twitch, "Enter the giveaway" is "there to redeem"
    When I press "Draw a winner"
    And the draw lands
    And I press "Accept the winner"
    Then on Twitch, Kettle_Kat's "Enter the giveaway" is "done"
    And on Twitch, Rookwood's "Enter the giveaway" is "done"
    And on Twitch, "Enter the giveaway" is "paused"

  @core @viewers/giveaway-reward-refunded
  Scenario Outline: Channel points that don't count go back at once
    Given Kettle_Kat followed me
    And I have the giveaway "Elden Ring key", with:
      | what                   | is                 |
      | A channel point reward | Enter the giveaway |
      | Who                    | Followers          |
    And <state>
    When <who> redeems "Enter the giveaway"
    Then on Twitch, <who>'s "Enter the giveaway" is "refunded"
    And <count> people are in the giveaway

    Examples:
      | state                                       | who        | count |
      | Kettle_Kat is in the giveaway               | Kettle_Kat | 1     |
      | the giveaway "Elden Ring key" is open       | Rookwood   | 0     |
      | the giveaway "Elden Ring key" is closed     | Kettle_Kat | 0     |
      | the giveaway "Elden Ring key" isn't running | Kettle_Kat | 0     |

  @by-hand @to-build @viewers/giveaway-reward-on-real-twitch
  Scenario: Channel points on the real Twitch
    Given my channel is an Affiliate
    And I have the giveaway "Elden Ring key", with:
      | what                   | is                 |
      | A channel point reward | Enter the giveaway |
      | Who                    | Followers          |
    And Kettle_Kat followed me
    When I run the giveaway "Elden Ring key"
    Then on Twitch, "Enter the giveaway" is "there to redeem"
    When Kettle_Kat redeems "Enter the giveaway"
    And Rookwood redeems "Enter the giveaway"
    Then on Twitch, Kettle_Kat's "Enter the giveaway" is "waiting"
    And on Twitch, Rookwood's "Enter the giveaway" is "refunded"
