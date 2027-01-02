Feature: Choosing the animation something plays

  Background:
    Given "!hype" plays the animation "Hype burst"
    And I have the command "!hype" open

  @screen @11/choose-in-one-press
  Scenario: One press chooses it, and closing the box changes nothing
    When I press "Change"
    Then "Folder" is set to "Base animations"
    And "Hype burst" is chosen
    When I point at "Confetti burst"
    Then only "Confetti burst" is playing
    And I hear nothing
    When I press the key "Esc"
    Then "Choose an animation" closes
    And "!hype" plays the animation "Hype burst"
    When I press "Change"
    And I set "Folder" to "Cosy"
    Then the list has 17 animations
    And "Cosy · Raid" is in the list
    When I choose "Cosy · Raid"
    And 1 second passes
    Then "Choose an animation" closes
    And "!hype" plays the animation "Cosy · Raid"

  @screen @animations/less-motion-stands-still
  Scenario: With less motion the tiles stand still
    Given my computer is set to show less motion
    When I press "Change"
    And I point at "Confetti burst"
    Then "Confetti burst" shows its picture
    And "Confetti burst" isn't playing
