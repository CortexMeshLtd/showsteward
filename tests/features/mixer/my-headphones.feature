Feature: What I hear in my headphones

  Background:
    Given the mixer is on
    And "Minecraft" is my game in the mixer

  @core @90/your-headphones
  Scenario: Turning the game down for myself only, here or in Windows
    Given viewers can hear "Minecraft" at 90
    When I set "Game" to 50 in my headphones
    Then Windows has "Minecraft" at 50
    And viewers can hear "Minecraft" at 90
    When I set "Minecraft" to 30 in Windows
    Then "Game" is at 30 in my headphones
    And viewers can hear "Minecraft" at 90
    When I press "Silence Game in your headphones"
    Then I can't hear "Minecraft"
    And viewers can hear "Minecraft" at 90
    When I press "Hear Game in your headphones"
    Then I can hear "Minecraft"
    When I mute "Minecraft" in Windows
    Then I can't hear "Minecraft"
    And viewers can hear "Minecraft" at 90

  @core @mixer/game-keeps-windows-volume @mixer/added-device-silent-for-me
  Scenario: What I add is as loud for me as makes sense
    Given the program "Minecraft" is closed
    And Windows has "Hollow Knight" at 60
    When I choose "Hollow Knight" as my game
    Then Windows has "Hollow Knight" at 60
    And "Game" is at 60 in my headphones
    When I add "Elgato HD60 X" to the mixer
    And I add "Rode NT-USB" to the mixer
    Then viewers can hear "Elgato HD60 X"
    And viewers can hear "Rode NT-USB"
    And I can't hear "Elgato HD60 X"
    And I can't hear "Rode NT-USB"
    When I turn on "Elgato HD60 X" in my headphones
    And I turn on "Rode NT-USB" in my headphones
    Then I can hear "Elgato HD60 X"
    And I can hear "Rode NT-USB"

  @core @mixer/listen-on-another-output @mixer/headphones-unplugged
  Scenario: Listening on something else, and my headphones come out
    Given "Listen on" is set to "Headphones (Arctis Nova)"
    And viewers can hear "Tidewater" at 45
    When I set "Listen on" to "Speakers (Realtek Audio)"
    Then the music and my alerts play for me on "Speakers (Realtek Audio)"
    When I set "Listen on" to "Headphones (Arctis Nova)"
    And I unplug "Headphones (Arctis Nova)"
    Then the music and my alerts play for me on "the computer's default output"
    And viewers can hear "Tidewater" at 45
    When I plug in "Headphones (Arctis Nova)"
    Then the music and my alerts play for me on "Headphones (Arctis Nova)"
