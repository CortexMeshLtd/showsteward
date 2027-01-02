Feature: My lights go back to how they were

  Background:
    Given Philips Hue is connected
    And the lights in "Office" are "warm white"
    And I have these rules:
      | name       | Philips Hue lights                      |
      | Pink       | Office, pink, put back after 30 seconds |
      | Blue       | Office, blue, put back after 30 seconds |
      | Blue stays | Office, blue                            |
      | Flash      | Office, flash                           |
      | Long pink  | Office, pink, put back after 5 minutes  |

  @core @68/later-step-wins
  Scenario: Two rules on one room: the later one wins, and the room goes back to before both
    When the rule "Pink" runs
    And 10 seconds pass
    And the rule "Blue" runs
    And 20 seconds pass
    Then the lights in "Office" are "blue"
    When 10 seconds pass
    Then the lights in "Office" are "warm white"
    When the rule "Pink" runs
    And the rule "Flash" runs
    And 30 seconds pass
    Then the lights in "Office" are "warm white"
    When the rule "Pink" runs
    And the rule "Blue stays" runs
    And 30 seconds pass
    Then the lights in "Office" are "blue"

  @core @lights/scene-comes-back
  Scenario Outline: The room goes back to <before>
    When the lights in "Office" are "<before>"
    And the rule "Pink" runs
    Then the lights in "Office" are "pink"
    When 30 seconds pass
    Then the lights in "Office" are "<before>"

    Examples:
      | before          |
      | the scene Relax |
      | off             |

  @core @lights/closing-puts-back
  Scenario: The lights go back when ShowSteward closes, crashes or loses the bridge
    When the rule "Long pink" runs
    And I close ShowSteward
    Then the lights in "Office" are "warm white"
    When I start ShowSteward
    And the rule "Long pink" runs
    And ShowSteward crashes
    And 10 minutes pass
    And I start ShowSteward
    Then the lights in "Office" are "warm white"
    When the rule "Long pink" runs
    And Philips Hue can't be reached
    And 5 minutes pass
    And Philips Hue answers again
    And 61 seconds pass
    Then the lights in "Office" are "warm white"

  @core @lights/put-back-too-old
  Scenario: Lights from days ago are left alone
    When the rule "Pink" runs
    And ShowSteward crashes
    And the lights in "Office" are "blue"
    And 2 days pass
    And I start ShowSteward
    Then the lights in "Office" are "blue"

  @core @lights/home-assistant-put-back-late
  Scenario Outline: Home Assistant was away when its lights were due back, for <time>
    Given Home Assistant is connected
    And I have the rule "Pink hall", with:
      | step           | does                                  |
      | Home Assistant | Hall, pink, put back after 30 seconds |
    When the lights in "Hall" are "warm white"
    And the rule "Pink hall" runs
    And Home Assistant can't be reached
    And 30 seconds pass
    And <time> pass
    And Home Assistant answers again
    And 61 seconds pass
    Then the lights in "Hall" are "<lights>"

    Examples:
      | time       | lights     |
      | 8 minutes  | warm white |
      | 11 minutes | pink       |
