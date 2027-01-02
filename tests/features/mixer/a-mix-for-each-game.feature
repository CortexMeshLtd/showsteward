Feature: Each game keeps its own mix

  Background:
    Given the mixer is on
    And I have the game "Blocks"

  @core @90/game-has-its-own
  Scenario: A new game starts with Default's mix, then each keeps its own
    Given I have the game "Racer"
    And the mixer has:
      | sound         | volume | silent in |
      | Game          | 65     | BRB       |
      | Alerts        | 70     |           |
      | Music         | 70     |           |
      | Effect sounds | 100    |           |
    When I pick the game "Blocks"
    Then the mixer has:
      | sound         | volume | silent in |
      | Game          | 65     | BRB       |
      | Alerts        | 70     |           |
      | Music         | 70     |           |
      | Effect sounds | 100    |           |
    When I set in the mixer:
      | sound         | volume | silent in |
      | Game          | 22     |           |
      | Alerts        | 33     |           |
      | Music         | 11     |           |
      | Effect sounds | 40     |           |
    And I pick the game "Default"
    Then the mixer has:
      | sound         | volume | silent in |
      | Game          | 65     | BRB       |
      | Alerts        | 70     |           |
      | Music         | 70     |           |
      | Effect sounds | 100    |           |
    When I pick the game "Blocks"
    Then the mixer has:
      | sound         | volume | silent in |
      | Game          | 22     |           |
      | Alerts        | 33     |           |
      | Music         | 11     |           |
      | Effect sounds | 40     |           |
    When I pick the game "Racer"
    Then the mixer has:
      | sound | volume | silent in |
      | Game  | 65     | BRB       |
      | Music | 70     |           |

  @core @mixer/same-for-every-game @mixer/muted-mic-stays-muted-between-games
  Scenario: What is mine stays the same in every game, my mute too
    When I pick the game "Blocks"
    And I choose the voice "Radio"
    And I set "Game" to 50 in my headphones
    And I turn on "Keep it level"
    And I add "Discord" to the mixer
    And I mute "Microphone" in the mixer
    And I pick the game "Default"
    Then my voice is "Radio"
    And "Game" is at 50 in my headphones
    And "Keep it level" is on
    And "Discord" is in the mixer
    And viewers can't hear "Microphone"
    When I unmute "Microphone" in the mixer
    And I pick the game "Blocks"
    Then viewers can hear "Microphone"

  @core @mixer/off-no-game-changes-volumes
  Scenario: With the mixer off, a game changes no volume
    Given viewers can hear "Tidewater"
    When I pick the game "Blocks"
    And I set "Music" to 10 in the mixer
    And I pick the game "Default"
    And I turn off the mixer
    And I turn the music up to 45
    And I pick the game "Blocks"
    Then the music is at 45
    When I turn on the mixer
    Then the music is at 10

  @core @mixer/panic-mute-isnt-the-games
  Scenario: What panic muted belongs to no game
    Given the mixer stands in for these in OBS:
      | source        |
      | Desktop Audio |
    And panic has these steps of my own:
      | step               | for           |
      | Mute an OBS source | Desktop Audio |
    And viewers can hear "Game"
    When I pick the game "Blocks"
    And I set off panic
    Then viewers can't hear "Game"
    When I pick the game "Default"
    Then viewers can't hear "Game"
    When I undo panic
    Then viewers can hear "Game"
    When I pick the game "Blocks"
    Then viewers can hear "Game"
