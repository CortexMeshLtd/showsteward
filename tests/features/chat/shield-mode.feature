Feature: Shield mode

  Background:
    Given I am signed in to Twitch

  @core @6c/shield-turned-on @6c/shield-turned-off @6c/shield-changed-on-twitch
  Scenario: One press turns shield mode on and off, and a moderator's shows here too
    Given it is "Friday 21:04"
    When I turn on "Shield mode"
    Then I am not asked anything
    And in my chat, "Shield mode" is on
    And above my chat, "Shield mode" has:
      | what         | is    |
      | Turned on by | me    |
      | At           | 21:04 |
    And my chat has the line "You turned on shield mode."
    When I turn off "Shield mode"
    Then in my chat, "Shield mode" is off
    And above my chat, "Shield mode" isn't showing
    When ModMina turns on "Shield mode" on Twitch
    Then above my chat, "Shield mode" has:
      | what         | is      |
      | Turned on by | ModMina |
      | At           | 21:04   |
    And my chat has the line "ModMina turned on shield mode."
    When ModMina turns off "Shield mode" on Twitch
    Then above my chat, "Shield mode" isn't showing

  @screen @chat/shield-bar @chat/shield-turning-on
  Scenario: The button says it is turning on, and the red bar says who did it
    Given it is "Friday 21:04"
    And I have the dashboard open
    And Twitch takes a while to answer
    When I press "Shield"
    Then I can't press "Turning on…"
    When Twitch answers again
    Then the Chat panel says "Shield mode is on · turned on by you at 21:04"
    And "Shield mode is on" is red
    And the page has no "Shield"
    When I press "Turn off"
    Then the Chat panel doesn't say "Shield mode is on"
    And I can press "Shield"
    When ModMina turns on "Shield mode" on Twitch
    Then the Chat panel says "Shield mode is on · turned on by ModMina at 21:04"
    And I can press "Turn off"

  @core @chat/shield-was-already-on
  Scenario: ShowSteward asks Twitch when it can have missed something
    Given I closed ShowSteward
    And ModMina turned on "Shield mode" on Twitch
    When I start ShowSteward
    Then above my chat, "Shield mode" is showing
    When I turn off "Shield mode"
    Then above my chat, "Shield mode" isn't showing
    When Twitch can't be reached
    And ModMina turns on "Shield mode" on Twitch
    And Twitch answers again
    Then above my chat, "Shield mode" is showing

  @core @chat/shield-not-turned-on
  Scenario Outline: I am never told it is on when it may not be
    Given <the case>
    When I turn on "Shield mode"
    Then I am told "<told>"
    And above my chat, "Shield mode" isn't showing

    Examples:
      | the case                                                   | told                                                                                                                             |
      | Twitch can't be reached                                    | Twitch didn't answer. Chat is as it was. Try again, or turn it on in Twitch's own chat.                                          |
      | Twitch doesn't answer                                      | Twitch didn't answer, so ShowSteward can't tell whether it changed. Check shield mode in Twitch's own chat before trying again.   |
      | Twitch has not let ShowSteward "Shield mode"               | ShowSteward does not have Twitch's permission to turn shield mode on and off yet. Choose Allow on Twitch, then try again.         |

  @core @chat/shield-on-though-no-answer-came
  Scenario: Turned on without an answer, the bar still shows once Twitch is asked again
    Given Twitch does as it is asked, but doesn't answer
    When I turn on "Shield mode"
    And Twitch answers again
    Then above my chat, "Shield mode" is showing

  @core @chat/shield-rule-runs
  Scenario Outline: Live, a rule turns shield mode on or off
    Given in my chat, "Shield mode" is <before>
    And I have the rule "Safety", with:
      | what        | is                                  |
      | Starts when | Someone chats                       |
      | Step        | Turn shield mode on or off: <set to> |
    When the rule "Safety" runs
    Then in my chat, "Shield mode" is <after>

    Examples:
      | before | set to        | after |
      | off    | On            | on    |
      | on     | On            | on    |
      | on     | Off           | off   |
      | off    | The other way | on    |
      | on     | The other way | off   |
