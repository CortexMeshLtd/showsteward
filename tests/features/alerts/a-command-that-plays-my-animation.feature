Feature: A command that plays my animation

  @screen @30/command-play-step @30/used-by-command
  Scenario: Giving a command an animation
    Given I have the animation "Second pop"
    And I have the command "!wave" open
    When I press "Add a step"
    And I choose "Play an animation"
    And I press "Change" on "Play an animation"
    And I choose "Base animations"
    And I choose "Second pop"
    Then "Play an animation" says "Second pop"
    When I open the Commands page
    Then "!wave" says 'Animation "Second pop"'
    When I open the animation "Second pop"
    And I press "Base animations" on "the path"
    And I choose "Second pop"
    Then "Used by" says "!wave"

  @core @30/command-plays-in-chat
  Scenario: Trying the command, and then a viewer uses it
    Given I have the animation "Second pop"
    And I have the command "!wave", with:
      | what              | is         |
      | Play an animation | Second pop |
    When I test the command "!wave"
    Then the animation "Second pop" plays
    And nothing is said in chat
    When the animation "Second pop" finishes
    And Kettle_Kat says "!wave" in chat
    Then the animation "Second pop" plays 2 times
