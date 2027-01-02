Feature: Trying an animation in OBS

  @core @28/send-test-to-obs
  Scenario: OBS shows it as I have it now, saved or not
    Given my overlay is open in OBS
    And I have the animation "My text pop"
    When I type "Hello, {user}" in the animation "My text pop"
    And I test the animation "My text pop"
    Then viewers see "Hello, mossy_owl"
    And the animation "My text pop" plays 1 time
    And nothing is sent to Twitch
    When OBS closes
    And I test the animation "My text pop"
    And OBS opens
    Then no animation plays
    When I test the animation "My text pop"
    Then the animation "My text pop" plays 2 times

  @screen @28/send-with-obs-closed
  Scenario: I am told what to look for, and can hide one that stays
    Given my overlay is open in OBS
    And I have the animation "My text pop"
    And I have the animation "My name bar" open
    When I press "Test in OBS"
    Then I am told "Look at OBS: it stays until you hide it"
    When I go to another page and come back
    Then I can press "Hide it"
    When I press "Hide it"
    Then I am told "Hidden. It is playing its way out"
    And the page has no "Hide it"
    When I open the animation "My text pop"
    And I press "Test in OBS"
    Then I am told "Look at OBS: it plays once in the scene on air"
    When OBS closes
    And I press "Test in OBS"
    Then I am told "Nothing played: no overlay is open"

  @core @animations/test-goes-first
  Scenario: A test goes before the alerts that are waiting
    Given my overlay is open in OBS
    And I have the animation "My text pop"
    And Kettle_Kat's follow alert is playing
    And SubSam's sub alert is waiting
    When I test the animation "My text pop"
    And Kettle_Kat's follow alert finishes
    Then the animation "My text pop" plays
    When the animation "My text pop" finishes
    Then SubSam's sub alert plays

  @by-hand @to-build @animations/hear-a-test-on-stream
  Scenario: I hear its sound where my viewers would
    Given I have the animation "My text pop" open
    When I press "Sound"
    And I choose the file "Whoosh"
    And I press "Test in OBS"
    Then I hear Whoosh on my stream's sound
