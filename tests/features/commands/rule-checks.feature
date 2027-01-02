Feature: The checks of a rule

  @screen @8a/time-and-scene-checks
  Scenario: Adding checks, some of them in a group
    Given I have the rule "Hello" open
    When I add the check "The OBS scene"
    Then I can choose these for "The OBS scene is or is not":
      | choice |
      | is     |
      | is not |
    When I choose "is not" for "The OBS scene is or is not"
    And I type "Gaming" in "OBS scene"
    And I add the check "A group: all, any or none of these"
    And I choose "None of these" for "The group passes when"
    And I add the check "The time of day" to the group
    And I set "From" to "02:00"
    And I set "Until" to "06:00"
    And I press "Save"
    Then the rule "Hello" has:
      | what                 | is                                  |
      | Check                | The OBS scene is not "Gaming"       |
      | Check, none of these | The time is between 02:00 and 06:00 |

  @core @commands/time-of-day
  Scenario Outline: A rule for part of the day
    Given I have the rule "Hello", with:
      | what    | is                                     |
      | Trigger | Someone chats                          |
      | Check   | The time is between <from> and <until> |
    And it is "<time>"
    When Kettle_Kat says "hello" in chat
    Then the rule "Hello" <runs or not>

    Examples:
      | from  | until | time  | runs or not |
      | 18:00 | 22:30 | 17:59 | doesn't run |
      | 18:00 | 22:30 | 18:00 | runs        |
      | 18:00 | 22:30 | 22:29 | runs        |
      | 18:00 | 22:30 | 22:30 | doesn't run |
      | 22:00 | 02:00 | 01:15 | runs        |
      | 22:00 | 02:00 | 15:00 | doesn't run |

  @core @commands/only-in-this-scene
  Scenario Outline: A rule for one scene, or for every other
    Given I have the rule "Hello", with:
      | what    | is                                    |
      | Trigger | Someone chats                         |
      | Check   | The OBS scene <is or is not> "Gaming" |
    And <what OBS shows>
    When Kettle_Kat says "hello" in chat
    Then the rule "Hello" <runs or not>

    Examples:
      | is or is not | what OBS shows               | runs or not |
      | is           | the scene on air is "Gaming" | runs        |
      | is           | the scene on air is "BRB"    | doesn't run |
      | is not       | the scene on air is "BRB"    | runs        |
      | is not       | the scene on air is "Gaming" | doesn't run |
      | is not       | OBS is closed                | doesn't run |

  @core @commands/all-any-or-none
  Scenario Outline: Checks can want all, any or none of them
    Given I am live
    And I have the rule "Hello", with:
      | what    | is                           |
      | Trigger | Someone chats                |
      | Checks  | <which>                      |
      | Check   | The viewer is a mod          |
      | Check   | The message contains "hello" |
    When <who> says "<words>" in chat
    Then the rule "Hello" <runs or not>

    Examples:
      | which         | who        | words | runs or not |
      | All of these  | ModMina    | hello | runs        |
      | All of these  | Kettle_Kat | hello | doesn't run |
      | Any of these  | Kettle_Kat | hello | runs        |
      | Any of these  | Kettle_Kat | hi    | doesn't run |
      | None of these | Kettle_Kat | hi    | runs        |
      | None of these | Kettle_Kat | hello | doesn't run |

  @core @commands/what-a-message-says
  Scenario Outline: A rule looks at what a message says
    Given I have the rule "Hello", with:
      | what    | is                  |
      | Trigger | Someone chats       |
      | Check   | The message <check> |
    When Kettle_Kat says "<message>" in chat
    Then the rule "Hello" <runs or not>

    Examples:
      | check                            | message      | runs or not |
      | is exactly "hello"               | Hello        | runs        |
      | is exactly "hello"               | hello there  | doesn't run |
      | starts with "good"               | Good evening | runs        |
      | contains "gg"                    | eggs         | runs        |
      | has the word "gg"                | eggs         | doesn't run |
      | has the word "gg"                | gg!          | runs        |
      | matches the pattern "good * all" | good day all | runs        |
      | matches the pattern "good * all" | good day     | doesn't run |

  @core @commands/how-much-money @commands/rule-instead-of-the-alert
  Scenario: A rule for bigger donations, which plays instead of the alert
    Given I have the rule "Big one", with:
      | what                                | is                         |
      | Trigger                             | A donation arrives         |
      | Check                               | The donation is £5 or more |
      | Also play the normal Donation alert | off                        |
    When Kettle_Kat donates £4.99 on Ko-fi
    Then the rule "Big one" doesn't run
    And Kettle_Kat's donation alert plays
    When Kettle_Kat's donation alert finishes
    And 2 seconds pass
    And Rookwood donates US$10 on Ko-fi
    Then the rule "Big one" doesn't run
    And Rookwood's donation alert plays
    When Rookwood's donation alert finishes
    And 2 seconds pass
    And SubSam donates £5.00 on Ko-fi
    Then the rule "Big one" runs
    And SubSam's donation alert doesn't play

  @core @commands/checks-while-live-unknown
  Scenario: ShowSteward can't tell yet whether I am live
    Given I have the rule "Hello", with:
      | what    | is                 |
      | Trigger | Someone chats      |
      | Check   | The stream is live |
    And Twitch hasn't said yet whether I am live
    When Kettle_Kat says "hello" in chat
    Then the rule "Hello" doesn't run
    When I test the rule "Hello"
    Then the test says "ShowSteward does not know yet whether you are live."

  @core @commands/scene-not-known
  Scenario: OBS is closed, so nobody can tell which scene is on air
    Given I have the rule "Hello", with:
      | what    | is                        |
      | Trigger | Someone chats             |
      | Check   | The OBS scene is "Gaming" |
    And OBS is closed
    When I test the rule "Hello"
    Then the test says "OBS is not connected, so ShowSteward cannot tell the scene."
