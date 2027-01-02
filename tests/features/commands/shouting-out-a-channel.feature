Feature: Shouting out a channel

  @core @8a/shout-out-channel
  Scenario: Testing the rule shouts nobody out, and a raid does
    Given I am live
    And I have the rule "Thank the raider", with:
      | what    | is                            |
      | Trigger | Someone raids you             |
      | Step    | Shout out a channel: "{user}" |
    When I test the rule "Thank the raider", with:
      | what   | is            |
      | Raider | OtherStreamer |
    Then the test says "Test run: would shout out OtherStreamer on Twitch."
    And nothing is sent to Twitch
    When OtherStreamer raids me with 42 viewers
    Then Twitch is sent:
      | what      | is            |
      | Shout-out | OtherStreamer |

  @screen @commands/shout-out-limits
  Scenario: The step says how often Twitch allows it, and what it still needs
    Given I am not signed in to Twitch
    And Twitch has not let ShowSteward "Shout-outs"
    And I have the rule "Hello" open
    When I add the step "Shout out a channel"
    Then the page says "Twitch allows one shout-out every 2 minutes, and one to the same channel every 60 minutes, only while you are live."
    And the page says "Connect Twitch on the Twitch page in the Studio so ShowSteward can send shout-outs."
    When I sign in to Twitch as "Comedymonkey"
    Then I can press "Allow on Twitch"
    When I let ShowSteward "Shout-outs" on Twitch
    Then the page has no "Allow on Twitch"

  @by-hand @to-build @commands/a-real-shout-out
  Scenario: Twitch really shows the shout-out
    Given I am live, and I allowed shout-outs from the step in my rule
    When another channel raids me
    Then Twitch shows the shout-out in my chat
