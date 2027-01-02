Feature: Listening to the mixer in my own OBS

  @by-hand @to-build @90/real-sound @mixer/recording-has-it-once
  Scenario: My voice, a game and music, with my own ears
    Given my own OBS is recording
    When I talk over a game and music with each voice, with background noise and breaths in and out, and with Richness low and high
    And I record 5 seconds, play them again while moving Richness, and press "Preview mix"
    Then I hear my words change in my headphones
    When I listen to the recording
    Then each voice sounds right, and the noise and breaths go without cutting a word
    And the game drops under my voice and comes back, and my voice and the webcam agree
    And it has none of my own test recordings a second time

  @by-hand @to-build @mixer/split-with-no-gap @mixer/followed-app-really-heard
  Scenario: A real music app, and the music moving over without a gap
    Given I follow Spotify or Apple Music, and it is playing
    When I press "Preview mix"
    Then I hear its music in the ten seconds that play back
    And the Music meter moves
    When I switch "Split music channel" off, and on again, with ShowSteward's own music playing
    Then its level in OBS's own audio mixer moves from ShowSteward Music to ShowSteward Mix and back
    And I hear no gap

  @by-hand @to-build @90/real-headphones @mixer/really-heard-on-another-output
  Scenario: A real game in my own headphones, then on my speakers
    Given OBS is recording while I play a game with music on
    When I turn the game down, silence it and bring it back with the blue slider
    Then I hear each change, and I hear alerts too
    And the recording has no bang and no gap
    When I choose the speakers under "Listen on" and send a test alert
    Then I hear the music and the alert from the speakers
    When I unplug the speakers
    Then I hear them on the computer's default output

  @by-hand @to-build @mixer/gap-in-a-real-recording
  Scenario: How long I am gone in a real recording
    Given my own OBS is recording my voice through the mixer
    When I end showsteward-mixer.exe in Task Manager while I talk
    Then in the recording I am gone for a few seconds at most

  @by-hand @to-build @90/real-deck
  Scenario: The mixer on a deck's dials
    Given one dial on my Loupedeck or Stream Deck + has the Game, and another has it in my headphones
    When I turn and press them
    Then the first changes what viewers hear, mutes it when pressed, and its screen follows
    And the second changes only what I hear, and the meters stay where they are
