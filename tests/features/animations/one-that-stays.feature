Feature: An animation that stays until I hide it

  Background:
    Given my overlay is open in OBS
    And I have the animation "My name bar"

  @core @28/lower-third-stays @28/alert-beside-lower-third @28/hide-lower-third-later
  Scenario: It stays beside my alerts until I hide it
    When I test the animation "My name bar"
    And 10 minutes pass
    Then on stream, "My name bar" is showing
    When Kettle_Kat follows me
    Then Kettle_Kat's follow alert plays
    And on stream, "My name bar" is showing
    When I refresh my overlay in OBS
    Then on stream, "My name bar" is showing
    When I hide the animation "My name bar"
    Then the animation "My name bar" plays its way out
    And on stream, "My name bar" isn't showing

  @core @animations/hidden-by-itself-after-an-hour
  Scenario: It never stays for ever
    Given "!bar" plays the animation "My name bar"
    When Kettle_Kat says "!bar" in chat
    And 59 minutes pass
    Then on stream, "My name bar" is showing
    When 2 minutes pass
    Then the animation "My name bar" plays its way out
    And on stream, "My name bar" isn't showing

  @core @animations/hidden-before-its-turn
  Scenario: I hide it before it has started
    Given "!hype" plays the animation "Hype burst"
    And "!bar" plays the animation "My name bar"
    When Kettle_Kat says "!hype" in chat
    And Kettle_Kat says "!bar" in chat
    Then the animation "Hype burst" plays
    When I hide the animation "My name bar"
    And the animation "Hype burst" finishes
    Then the animation "My name bar" doesn't play
