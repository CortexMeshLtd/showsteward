Feature: Closing ShowSteward during a panic

  Background:
    Given I am signed in to Twitch
    And OBS has the scenes:
      | scene         | layout |
      | Gameplay      | Main   |
      | Be right back | Main   |
    And the scene on air is "Gameplay"

  @core @6d/panic-kept-over-restart
  Scenario: Panic is still on after a restart, and only what was held is lost
    Given I have the command "!hello", with:
      | what          | is         |
      | Reply in chat | Hi, {user} |
    And on stream, "Goal bar" is showing
    When I set off panic
    And Kettle_Kat follows me
    And Rookwood says "!hello" in chat
    And ShowSteward restarts
    Then panic is on
    And nothing shows on stream
    When SubSam subscribes at tier 1
    Then SubSam's sub alert is waiting
    When I undo panic
    Then the scene on air is "Gameplay"
    And on stream, "Goal bar" is showing
    And nothing is said in chat
    When I press "Play them one by one"
    Then SubSam's sub alert plays
    And Kettle_Kat's follow alert doesn't play

  @core @6d/closing-after-undo
  Scenario: Closing straight after Undo loses nothing
    When I set off panic
    Then the scene on air is "Be right back"
    When OBS doesn't answer
    And Twitch doesn't answer
    And I undo panic, and close ShowSteward before that is done
    And I start ShowSteward
    And OBS answers again
    And Twitch answers again
    And 5 seconds pass
    Then the scene on air is "Gameplay"
    And in my chat, "Followers-only" is off
    And in my chat, "Shield mode" is off
