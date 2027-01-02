Feature: Viewers earn points

  @core @64/live-earning-and-commands @viewers/points-only-while-live
  Scenario: Watching earns, only while I am live
    Given I am not live
    And these people are in my chat:
      | who        |
      | Kettle_Kat |
    When 10 minutes pass
    Then Kettle_Kat has 0 Coins
    When my stream starts
    And 4 minutes pass
    Then Kettle_Kat has 0 Coins
    When 2 minutes pass
    Then Kettle_Kat has 10 Coins
    When 5 minutes pass
    Then Kettle_Kat has 20 Coins

  @core @viewers/points-subscriber-earns-more @viewers/points-nobody-earns @viewers/currency-starts-quiet
  Scenario: Who earns what for the same five minutes
    Given I am live
    And chatting earns nothing
    And I have the currencies "Coins, Gems"
    And these people are in my chat:
      | who            | subscribes | has chatted |
      | Kettle_Kat     | no         | no          |
      | SubSam         | yes        | yes         |
      | Rookwood       | yes        | no          |
      | my own account | no         | yes         |
      | Nightbot       | no         | yes         |
      | StreamElements | no         | yes         |
    When 5 minutes of my stream are counted
    Then these people have Coins:
      | who            | has |
      | Kettle_Kat     | 10  |
      | SubSam         | 20  |
      | Rookwood       | 10  |
      | my own account | 0   |
      | Nightbot       | 0   |
      | StreamElements | 0   |
    And nobody's Gems change

  @core @viewers/points-bot-account-earns-nothing
  Scenario: The account ShowSteward talks from earns nothing
    Given I connected my bot account "StreamBot"
    And I am live
    And these people are in my chat:
      | who            |
      | Kettle_Kat     |
      | my bot account |
    When 5 minutes of my stream are counted
    Then these people have Coins:
      | who            | has |
      | Kettle_Kat     | 10  |
      | my bot account | 0   |

  @core @viewers/points-chatting
  Scenario: Chatting earns once in five minutes
    Given I am live
    And watching earns nothing
    When Kettle_Kat says "hello" in chat
    Then Kettle_Kat has 2 Coins
    When 4 minutes pass
    And Kettle_Kat says "hello" in chat
    Then Kettle_Kat has 2 Coins
    When 1 minute passes
    And Kettle_Kat says "hello" in chat
    Then Kettle_Kat has 4 Coins

  @core @viewers/points-for-support @viewers/points-for-a-donation @viewers/points-gift-receiver
  Scenario Outline: Supporting the stream earns
    Given I am live
    And watching earns nothing
    And these people have Coins:
      | who        | has |
      | Kettle_Kat | 10  |
      | Rookwood   | 0   |
    When Kettle_Kat <supports>
    Then these people have Coins:
      | who        | has   |
      | Kettle_Kat | <has> |
      | Rookwood   | 0     |

    Examples:
      | supports                           | has |
      | follows me                         | 60  |
      | subscribes at tier 1               | 260 |
      | resubscribes for month 3 with "Hi" | 260 |
      | gifts 5 subs                       | 510 |
      | gifts a sub to Rookwood            | 110 |
      | cheers 99 bits                     | 10  |
      | cheers 100 bits                    | 20  |
      | cheers 250 bits                    | 30  |
      | spends 200 bits on a Power-up      | 30  |
      | raids me with 42 viewers           | 110 |
      | donates £5.50 on Ko-fi             | 110 |

  @core @viewers/points-support-without-a-viewer @viewers/points-not-for-tests
  Scenario Outline: Support and tests that earn nobody anything
    Given I am live
    And watching earns nothing
    And Kettle_Kat has 10 Coins
    When <support>
    Then Activity says "<line>"
    And nobody's Coins change

    Examples:
      | support                          | line     |
      | somebody gifts 1 sub             | gifted   |
      | somebody cheers 100 bits         | cheered  |
      | Kettle_Kat donates US$5 on Ko-fi | donated  |
      | NewHere donates £5.50 on Ko-fi   | donated  |
      | "Aunt Mary" donates £5 on Ko-fi  | donated  |
      | I send a test follow             | followed |

  @core @viewers/points-not-for-rehearsals
  Scenario: A rehearsal earns nobody anything
    Given Kettle_Kat has 10 Coins
    And I started a rehearsal
    When a pretend viewer follows me
    And 10 minutes pass
    Then Activity says "followed"
    And nobody's Coins change

  @core @viewers/points-follow-once
  Scenario: Following again earns nothing
    Given I am live
    And watching earns nothing
    When Kettle_Kat follows me
    Then Kettle_Kat has 50 Coins
    When Kettle_Kat stops following me
    And Kettle_Kat follows me
    Then Kettle_Kat has 50 Coins
    When I reset everyone's Coins
    And Kettle_Kat follows me
    Then Kettle_Kat has 0 Coins
    When ShowSteward restarts
    And Kettle_Kat follows me
    Then Kettle_Kat has 0 Coins
    And Activity says "Kettle_Kat followed" 4 times

  @core @viewers/points-chatters-unknown
  Scenario: Twitch can't say who is in chat
    Given I am live
    And chatting earns nothing
    And Twitch doesn't answer who is in my chat
    When Kettle_Kat says "hello" in chat
    And 5 minutes of my stream are counted
    Then these people have Coins:
      | who        | has |
      | Kettle_Kat | 10  |
      | Rookwood   | 0   |
