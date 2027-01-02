Feature: The scenes my music is in, on the OBS page and in the mixer

  Background:
    Given OBS has the scenes:
      | scene    | sources           |
      | Gameplay | ShowSteward Music |
      | BRB      |                   |
    And the scene on air is "Gameplay"

  @core @mixer/music-stays-out-of-a-scene
  Scenario: Viewers don't hear the music in a scene I left it out of, and I go on hearing it
    Given the mixer is off
    And I play "Tidewater"
    When I turn on the mixer
    Then "Music" is off for "BRB" in the mixer
    And viewers can hear "Tidewater"
    When I switch to the scene "BRB"
    And 5 seconds pass
    Then viewers can't hear "Tidewater"
    And I can hear "Tidewater"
    And music is playing
    When I switch to the scene "Gameplay"
    Then viewers can hear "Tidewater"

  @core @mixer/music-stays-out-in-every-game
  Scenario: It stays out in each game's mix, and when the mixer has been off
    Given I have the game "Blocks"
    And the mixer is on
    When I pick the game "Blocks"
    Then "Music" is off for "BRB" in the mixer
    When I turn off the mixer
    Then the source "ShowSteward Music" isn't in the scene "BRB"
    And "Music" is off for "BRB" in the mixer
    When I pick the game "Default"
    And I turn on the mixer
    And I pick the game "Blocks"
    Then "Music" is off for "BRB" in the mixer
    When I turn off the mixer
    And I add "ShowSteward Music" to the scene "BRB" in OBS
    And I turn on the mixer
    And I pick the game "Default"
    Then "Music" is on for "BRB" in the mixer

  @screen @mixer/music-scenes-on-both-pages
  Scenario: The OBS page and the Mixer page say the same
    Given the mixer is on
    When I open the OBS page
    Then the page says "Left out of BRB"
    When I choose "BRB" in the menu of "Add to another scene"
    Then I am told "Added to BRB"
    And the page doesn't say "Left out of BRB"
    And "Music" is on for "BRB" in the mixer
    When I turn off "Music" for "Gameplay" in the mixer
    Then the page says "Left out of Gameplay"
    When I turn off the mixer
    Then the source "ShowSteward Music" is in the scene "BRB"

  @core @mixer/music-out-of-a-scene-is-on-no-track
  Scenario: A recording or a VOD with the music on a track of its own has no music from that scene
    Given the mixer is on
    And "Split music channel" is on
    And I play "Tidewater"
    When I switch to the scene "BRB"
    Then viewers can't hear "Tidewater"
    And I can hear "Tidewater"
    When I turn off "Split music channel"
    Then viewers can't hear "Tidewater"
    When I switch to the scene "Gameplay"
    Then viewers can hear "Tidewater"

  @core @mixer/music-put-in-a-scene-from-the-mixer
  Scenario Outline: Music I put in a scene in the mixer is there in OBS too, and stays
    Given the mixer is <first>
    When I turn on "Music" for "BRB" in the mixer
    And I turn off the mixer
    Then the source "ShowSteward Music" is in the scene "BRB"
    When I turn on the mixer
    Then "Music" is on for "BRB" in the mixer

    Examples:
      | first |
      | on    |
      | off   |
