Feature: Counting from chat

  Background:
    Given I have the counter "Deaths", with:
      | what                      | is                     |
      | Count                     | 12                     |
      | Command                   | !deaths                |
      | Who can change it         | Mods                   |
      | Who can ask for the count | Everyone               |
      | Reply                     | Deaths so far: {count} |

  @core @9c/counting-from-chat
  Scenario: Mods count together, and the same death counts once
    When ModMina says "!deaths +" in chat
    Then ShowSteward says "Deaths so far: 13" in chat
    And the counter "Deaths" is at 13
    When 2 seconds pass
    And ModOtto says "!deaths +" in chat
    Then the counter "Deaths" is at 13
    When I press "+" on the counter "Deaths"
    Then the counter "Deaths" is at 14
    When 5 seconds pass
    And ModOtto says "!deaths +" in chat
    Then the counter "Deaths" is at 15

  @core @commands/ways-to-change-a-counter
  Scenario Outline: What can be typed after the command
    When ModMina says "<message>" in chat
    Then the counter "Deaths" is at <count>

    Examples:
      | message       | count |
      | !deaths +3    | 15    |
      | !deaths + 3   | 15    |
      | !deaths -     | 11    |
      | !deaths -2    | 10    |
      | !deaths -20   | 0     |
      | !deaths 20    | 20    |
      | !deaths 0     | 0     |
      | !deaths +lots | 12    |
      | !deaths +0    | 12    |

  @core @commands/anyone-asks-for-the-count
  Scenario: Viewers ask for the count, and can't change it
    When these people chat:
      | who        | says      |
      | Kettle_Kat | !deaths + |
      | Kettle_Kat | !deaths   |
      | Rookwood   | !deaths   |
    Then ShowSteward says "Deaths so far: 12" in chat
    When 5 seconds pass
    And Rookwood says "!deaths" in chat
    Then ShowSteward says "Deaths so far: 12" in chat

  @core @commands/who-can-count
  Scenario Outline: I choose who can change it
    Given Kettle_Kat followed me
    When I change the counter "Deaths" to have:
      | what              | is    |
      | Who can change it | <who> |
    And <someone> says "!deaths +" in chat
    Then the counter "Deaths" is at <count>

    Examples:
      | who       | someone    | count |
      | Everyone  | NewHere    | 13    |
      | Followers | Kettle_Kat | 13    |
      | Followers | NewHere    | 12    |
      | Subs      | SubSam     | 13    |
      | VIPs      | SubSam     | 12    |
      | VIPs      | VipVera    | 13    |

  @core @commands/count-with-no-reply
  Scenario: A counter that counts quietly, and then not from chat at all
    When I change the counter "Deaths" to have:
      | what  | is |
      | Reply |    |
    And I say "!deaths +" in chat
    Then the counter "Deaths" is at 13
    And nothing is said in chat
    When I change the counter "Deaths" to have:
      | what                | is  |
      | Change it from chat | off |
    And 5 seconds pass
    And ModMina says "!deaths +" in chat
    Then the counter "Deaths" is at 13
