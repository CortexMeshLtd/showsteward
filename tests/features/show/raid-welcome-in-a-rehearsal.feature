Feature: Practising a raid welcome in a rehearsal

  Background:
    Given I am not live
    And in my chat, "Followers-only" is set to "10 minutes"

  @core @57/rehearsal-raid-welcomed @show/pretend-raid-goes-with-the-rehearsal
  Scenario: A pretend raid can be welcomed without a word to Twitch, and its button goes with the rehearsal
    Given OtherStreamer raided me with 42 viewers
    When I start a rehearsal
    And I press "Raid" in the Rehearsal bar
    And I welcome the pretend raid
    Then the welcome says:
      | line               | why                                |
      | Shouted out        | Rehearsal: nothing went to Twitch. |
      | Said hello in chat | Rehearsal: nothing went to Twitch. |
      | Everyone can chat  | Rehearsal: nothing went to Twitch. |
    And nothing is sent to Twitch
    And in my chat, "Followers-only" is set to "10 minutes"
    When I press "Raid" in the Rehearsal bar
    Then the pretend raid can be welcomed
    When I end the rehearsal
    Then the pretend raid can't be welcomed
    And OtherStreamer's raid can be welcomed

  @core @show/real-raid-while-i-rehearse
  Scenario: A real raid during a rehearsal can still be welcomed after it
    Given I started a rehearsal
    When OtherStreamer raids me with 42 viewers
    And 2 minutes pass
    And I end the rehearsal
    Then OtherStreamer's raid can be welcomed
    When 8 minutes pass
    Then no raid can be welcomed
