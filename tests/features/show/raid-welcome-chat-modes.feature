Feature: Letting raiders chat for a while

  Background:
    Given I am live
    And in my chat, "Followers-only" is set to "10 minutes"
    And OtherStreamer raided me with 42 viewers

  @core @57/hello-once-modes-back @show/panel-says-when-modes-come-back
  Scenario: Followers-only comes back after 10 minutes, exactly as it was
    When it is "20:51"
    And Rookwood raids me with 10 viewers
    And I welcome Rookwood
    Then the welcome says:
      | line              | why                                |
      | Everyone can chat | Followers-only comes back at 21:01 |
    And in my chat, "Followers-only" is off
    When 9 minutes pass
    Then in my chat, "Followers-only" is off
    When 1 minute passes
    Then in my chat, "Followers-only" is set to "10 minutes"
    And ShowSteward has said hello to Rookwood 1 time

  @core @show/both-modes-come-back @show/second-raid-keeps-chat-open
  Scenario: Subs-only goes and comes back too, and welcoming a second raid keeps chat open longer
    Given in my chat, "Subs-only" is on
    When I welcome OtherStreamer
    Then in my chat, "Followers-only" is off
    And in my chat, "Subs-only" is off
    When 6 minutes pass
    And Rookwood raids me with 10 viewers
    And I welcome Rookwood
    And 9 minutes pass
    Then in my chat, "Followers-only" is off
    When 1 minute passes
    Then in my chat, "Followers-only" is set to "10 minutes"
    And in my chat, "Subs-only" is on

  @core @57/mode-put-back-left
  Scenario: A mode I put back on myself is left alone
    When I welcome OtherStreamer
    And I set "Followers-only" to "30 minutes" in my chat
    And 10 minutes pass
    Then in my chat, "Followers-only" is set to "30 minutes"
    And Activity doesn't say "Followers-only couldn't be put back on after the raid."

  @core @show/modes-back-when-the-raider-is-banned @show/modes-back-after-a-restart
  Scenario: The modes come back at once for a banned raider, and after ShowSteward was closed
    When I welcome OtherStreamer
    Then in my chat, "Followers-only" is off
    When I ban OtherStreamer
    Then in my chat, "Followers-only" is set to "10 minutes"
    When Rookwood raids me with 10 viewers
    And I welcome Rookwood
    Then in my chat, "Followers-only" is off
    When I close ShowSteward
    And 30 minutes pass
    And I start ShowSteward
    Then in my chat, "Followers-only" is set to "10 minutes"

  @core @show/modes-wait-for-the-panic
  Scenario: During a panic the modes wait
    When I welcome OtherStreamer
    Then in my chat, "Followers-only" is off
    When 9 minutes pass
    And I set off panic
    And 5 minutes pass
    And I undo panic
    And 1 minute passes
    Then in my chat, "Followers-only" is set to "10 minutes"

  @core @show/modes-could-not-come-back
  Scenario: I am told when a mode can't be put back
    When I welcome OtherStreamer
    And Twitch refuses every change to my chat modes
    And 20 minutes pass
    Then Activity says "Followers-only couldn't be put back on after the raid."
    And Activity says "Turn it on in Chat modes."
