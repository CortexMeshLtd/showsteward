Feature: The pre-show check with the mixer on

  Background:
    Given the mixer is on
    And the scene on air is "BRB"
    And "Minecraft" is my game in the mixer

  @core @90/tested-in-any-scene
  Scenario: Both are heard without changing scene
    Given these are silent in "BRB":
      | sound      |
      | Microphone |
      | Game       |
    And the program "Minecraft" is making sound
    When I run the pre-show check
    And I speak
    Then the pre-show check says:
      | line                  | note                                   |
      | Your microphone works | It stays silent in BRB, as you set it. |
      | Your game is heard    | It stays silent in BRB, as you set it. |
    And the scene on air is "BRB"

  @core @mixer/check-says-what-is-wrong
  Scenario Outline: The check says what viewers would miss
    Given <what is wrong>
    When I run the pre-show check
    Then the pre-show check says "<words>"

    Examples:
      | what is wrong                              | words                                             |
      | the program "Minecraft" is closed          | Your game isn't open                              |
      | the program "Minecraft" is open and silent | Your game is open, but it makes no sound          |
      | "Microphone" is muted in the mixer         | Your microphone is muted in the mixer             |
      | "Microphone" is at 0 in the mixer          | Your microphone is turned right down in the mixer |
      | "Microphone" isn't plugged in              | Your microphone isn't plugged in                  |

  @core @mixer/check-says-no-game
  Scenario: The check says when there is no game in the mixer
    Given the mixer stands in for these in OBS:
      | source        |
      | Desktop Audio |
    When I take "Minecraft" out of the mixer
    And I run the pre-show check
    Then the pre-show check says "No game is chosen in the mixer"
