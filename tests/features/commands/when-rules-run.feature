Feature: When rules run

  @screen @8a/running-settings-kept
  Scenario: What I choose under Running is kept
    Given I have the rule "Water" open
    When I press "Settings"
    And I choose "Ignore the new one" for "If it's triggered again while it is still running"
    And I choose "Stop the rule" for "If an action fails"
    And I press "Save"
    And I go to another page
    And I open the rule "Water"
    Then "Running" says "Triggered again while running: ignore the new one · if a step fails, stop"
    When I press "Settings"
    Then "Ignore the new one" is chosen
    And "Stop the rule" is chosen

  @core @commands/started-while-running
  Scenario Outline: A rule is started again while it is still running
    Given I have the rule "Slow", with:
      | what                                              | is                                   |
      | Trigger                                           | Someone chats                        |
      | Step                                              | Wait 10 seconds                      |
      | Step                                              | Send a chat message: "Hello, {user}" |
      | If it's triggered again while it is still running | <setting>                            |
    When Kettle_Kat says "hi" in chat
    And 2 seconds pass
    And Rookwood says "hi" in chat
    And 10 seconds pass
    Then ShowSteward has said "Hello, Kettle_Kat" in chat 1 time
    And ShowSteward has said "Hello, Rookwood" in chat <by 12 s> times
    When 8 seconds pass
    Then ShowSteward has said "Hello, Rookwood" in chat <by 20 s> times

    Examples:
      | setting            | by 12 s | by 20 s |
      | Wait its turn      | 0       | 1       |
      | Run alongside      | 1       | 1       |
      | Ignore the new one | 0       | 0       |

  @core @commands/a-step-fails
  Scenario Outline: A step of a rule doesn't work
    Given I have the rule "Hello", with:
      | what               | is                             |
      | Trigger            | Someone follows                |
      | Step               | Post to Discord: "New friend!" |
      | Step               | Send a chat message: "Thanks!" |
      | If an action fails | <setting>                      |
    And Discord can't be reached
    When Kettle_Kat follows me
    Then the step "Post to Discord" of the rule "Hello" failed
    And ShowSteward has said "Thanks!" in chat <times> times

    Examples:
      | setting                | times |
      | Carry on with the rest | 1     |
      | Stop the rule          | 0     |

  @core @commands/changed-while-waiting @commands/switched-off-while-waiting
  Scenario: I change a rule, and then switch it off, while somebody is waiting for it
    Given I have the rule "Slow", with:
      | what                                              | is                                   |
      | Trigger                                           | Someone chats                        |
      | Step                                              | Wait 10 seconds                      |
      | Step                                              | Send a chat message: "Hello, {user}" |
      | If it's triggered again while it is still running | Wait its turn                        |
    When Kettle_Kat says "hi" in chat
    And Rookwood says "hi" in chat
    And I change the rule "Slow" to have:
      | what | is                                    |
      | Step | Wait 10 seconds                       |
      | Step | Send a chat message: "Cheers, {user}" |
    And 20 seconds pass
    Then ShowSteward has said "Hello, Kettle_Kat" in chat 1 time
    And ShowSteward has said "Cheers, Rookwood" in chat 1 time
    When SubSam says "hi" in chat
    And VipVera says "hi" in chat
    And I turn off the rule "Slow"
    And 20 seconds pass
    Then ShowSteward has said "Cheers, SubSam" in chat 1 time
    And ShowSteward doesn't say "Cheers, VipVera" in chat

  @core @commands/never-answers-itself
  Scenario: ShowSteward never answers its own messages
    Given I have the rule "Hello", with:
      | what    | is                                            |
      | Trigger | Someone chats                                 |
      | Check   | The message contains "hello"                  |
      | Step    | Send a chat message: "hello {user}, welcome!" |
    When Kettle_Kat says "hello" in chat
    Then ShowSteward says "hello Kettle_Kat, welcome!" in chat
    And the rule "Hello" runs 1 time

  @core @commands/two-rules-go-round-once
  Scenario: Two rules that set each other off stop after one round
    Given OBS has the scenes:
      | scene  |
      | Gaming |
      | BRB    |
    And the scene on air is "BRB"
    And I have these rules:
      | name | trigger                           | step                     |
      | Away | The OBS scene changes to "Gaming" | Switch scene to "BRB"    |
      | Back | The OBS scene changes to "BRB"    | Switch scene to "Gaming" |
    When I switch to the scene "Gaming"
    Then OBS goes through the scenes "Gaming, BRB, Gaming"
    And the scene on air is "Gaming"

  @core @commands/runaway-rule-rests
  Scenario: A rule that runs away is switched off for a minute, and can run again after it
    Given OBS has the scenes:
      | scene  |
      | Gaming |
      | BRB    |
    And the scene on air is "Gaming"
    And the counter "Scenes" is at 0
    And I have the rule "Scene count", with:
      | what    | is                         |
      | Trigger | The OBS scene changes      |
      | Step    | Add to a counter: "Scenes" |
    When I switch to another scene 21 times within 10 seconds
    Then the counter "Scenes" is at 20
    And Activity says "Scene count ran 20 times in 10 seconds, so it is off for a minute"
    When 1 minute passes
    And I switch to the scene "Gaming"
    Then the counter "Scenes" is at 21

  @core @commands/many-viewers-are-not-a-runaway @commands/only-so-many-wait
  Scenario: A crowd isn't a rule running away, but only 20 can wait for a rule to be free
    Given the counter "Follows" is at 0
    And I have the rule "Count them", with:
      | what                                              | is                          |
      | Trigger                                           | Someone follows             |
      | Step                                              | Add to a counter: "Follows" |
      | If it's triggered again while it is still running | Run alongside               |
    And I have the rule "Slow", with:
      | what                                              | is                                     |
      | Trigger                                           | Someone follows                        |
      | Step                                              | Wait 10 seconds                        |
      | Step                                              | Send a chat message: "Welcome, {user}" |
      | If it's triggered again while it is still running | Wait its turn                          |
    When 100 people follow me within 1 second
    And NewHere follows me
    Then the counter "Follows" is at 101
    And the rule "Count them" is on
    When 20 minutes pass
    Then the rule "Slow" runs 21 times
    And ShowSteward doesn't say "Welcome, NewHere" in chat

  @core @commands/rule-runs-another-rule
  Scenario: One rule can run another, which still has its own checks
    Given I have the rule "Thanks", with:
      | what  | is                             |
      | Check | The viewers are 10 or more     |
      | Step  | Send a chat message: "Thanks!" |
    And I have the rule "Raids", with:
      | what    | is                   |
      | Trigger | Someone raids you    |
      | Step    | Run a rule: "Thanks" |
    When OtherStreamer raids me with 2 viewers
    Then the rule "Raids" runs
    And the rule "Thanks" doesn't run
    When Rookwood raids me with 12 viewers
    Then the rule "Thanks" runs
