Feature: Choosing which programs viewers hear

  Background:
    Given the mixer is on

  @core @90/games-chosen-not-guessed
  Scenario: Viewers hear whichever of my games is open, and never a program I didn't choose
    Given my games in the mixer are:
      | game          |
      | Minecraft     |
      | Hollow Knight |
    And the program "Google Chrome" is making sound
    When I open the program "Hollow Knight"
    Then viewers can hear "Hollow Knight"
    And viewers can't hear "Google Chrome"
    When I open the program "Minecraft"
    Then viewers can hear "Minecraft"
    And viewers can hear "Hollow Knight"
    When I take "Hollow Knight" out of the mixer
    Then viewers can hear "Minecraft"
    And viewers can't hear "Hollow Knight"
    When I close the program "Minecraft"
    Then viewers can't hear "Game"
    And viewers can't hear "Google Chrome"

  @core @mixer/sound-renamed @mixer/undo-a-taken-out-sound @mixer/everything-else
  Scenario: A sound I add keeps its name, comes back when taken out by mistake, and is never heard twice
    Given "Minecraft" is my game in the mixer
    When I add "Google Chrome" to the mixer
    And I add "Discord" to the mixer
    And I rename "Google Chrome" to "Browser" in the mixer
    And I set "Browser" to 60 in the mixer
    And ShowSteward restarts
    Then viewers can hear "Google Chrome" at 60
    And the sounds in the mixer are in this order:
      | sound      |
      | Microphone |
      | Game       |
      | Alerts     |
      | Music      |
      | Browser    |
      | Discord    |
    When I take "Browser" out of the mixer
    And I press "Undo"
    Then "Browser" is at 60 in the mixer
    And the sounds in the mixer are in this order:
      | sound      |
      | Microphone |
      | Game       |
      | Alerts     |
      | Music      |
      | Browser    |
      | Discord    |
    When I add "Everything else on this PC" to the mixer
    Then viewers can hear every other program
    And viewers hear "Google Chrome" only once
    And viewers hear "Minecraft" only once
