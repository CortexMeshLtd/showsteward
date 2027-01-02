Feature: What viewers do on Twitch plays my alerts

  @core @33/real-cheer @33/real-raid @33/reward-redeemed @33/twitch-reward-own-animation @33/anonymous-cheer
  Scenario: Cheers, raids and rewards play their alerts, and somebody anonymous is never named
    Given I am live
    And I have the channel reward "Hydrate!"
    And I have the channel reward "Stretch!", with:
      | what      | is     |
      | Animation | Splash |
    When Kettle_Kat cheers 100 bits with "Cheer100 great build"
    Then the alerts play in this order:
      | who        | alert | says        | message     |
      | Kettle_Kat | cheer | 100 bits    | great build |
    When OtherStreamer raids me with 42 viewers
    Then the alerts play in this order:
      | who           | alert | says       |
      | OtherStreamer | raid  | 42 viewers |
    When Rookwood redeems "Hydrate!"
    Then the alerts play in this order:
      | who      | alert  | says     |
      | Rookwood | reward | Hydrate! |
    When Rookwood redeems "Stretch!"
    Then the animation "Splash" plays
    And viewers see "Rookwood redeemed Stretch!" at the bottom left
    When an anonymous viewer cheers 100 bits
    And an anonymous viewer gifts 5 subs
    Then the alerts play in this order:
      | who       | alert |
      | Anonymous | cheer |
      | Anonymous | gift  |

  @core @33/single-gifted-sub
  Scenario: One gifted sub is one alert that names who got it, if Twitch says so in time
    Given I am live
    And the gift alert has:
      | what       | is                       |
      | First line | {user} gifted {recipient} |
    When Twitch says, in this order:
      | what                             |
      | Rookwood gifts 1 sub             |
      | SubSam gets a gifted sub         |
    Then the alerts play in this order:
      | who      | alert | to     |
      | Rookwood | gift  | SubSam |
    When Twitch says, in this order:
      | what                             |
      | SubSam gets a gifted sub         |
      | Rookwood gifts 1 sub             |
    Then the alerts play in this order:
      | who      | alert | to     |
      | Rookwood | gift  | SubSam |
    When all the alerts have played
    And Twitch says, in this order:
      | what                 |
      | Rookwood gifts 1 sub |
    Then no alert plays
    When 2 seconds pass
    Then the alerts play in this order:
      | who      | alert | to |
      | Rookwood | gift  |    |

  @core @33/several-gifted-subs
  Scenario: Several gifted subs are one alert, whenever the names come, and never name the wrong person
    Given I am live
    And the gift alert has:
      | what       | is                       |
      | First line | {user} gifted {recipient} |
    When Twitch says, in this order:
      | what                       | how far apart |
      | 5 viewers get a gifted sub | at once       |
      | Rookwood gifts 5 subs      | at once       |
    Then the alerts play in this order:
      | who      | alert | subs |
      | Rookwood | gift  | 5    |
    When Twitch says, in this order:
      | what                       | how far apart |
      | Rookwood gifts 5 subs      | at once       |
      | 5 viewers get a gifted sub | at once       |
    Then the alerts play in this order:
      | who      | alert | subs |
      | Rookwood | gift  | 5    |
    When Twitch says, in this order:
      | what                       | how far apart |
      | Rookwood gifts 5 subs      | at once       |
      | 5 viewers get a gifted sub | 6 seconds     |
    Then the alerts play in this order:
      | who      | alert | subs |
      | Rookwood | gift  | 5    |
    When Twitch says, in this order:
      | what                       |
      | Rookwood gifts 5 subs      |
      | 3 viewers get a gifted sub |
      | Kettle_Kat gifts 1 sub     |
      | SubSam gets a gifted sub   |
      | 2 viewers get a gifted sub |
    Then the alerts play in this order:
      | who        | alert | subs | to               |
      | Rookwood   | gift  | 5    |                  |
      | Kettle_Kat | gift  | 1    | SubSam or nobody |

  @by-hand @to-build @33/real-follow
  Scenario: What real viewers do plays its alert in OBS
    Given I am live, with my overlay in OBS
    When real viewers follow, cheer, redeem a reward, gift subs, raid me and share a watch streak
    Then each plays its own alert in OBS once, and I can hear its sound
    And the watch streak's alert has their streak and message
