Feature: Music follows the stream

  @core @music/starts-with-stream
  Scenario: Music starts with my stream
    Given I chose a playlist to start with my stream
    When my stream starts
    Then the playlist starts playing

  @core @music/own-music-left-alone
  Scenario: Music I already have on is left alone
    Given I chose a playlist to start with my stream
    And viewers can already hear music I put on
    When my stream starts
    Then the music I put on carries on

  @core @9t/starts-and-ends-with-stream
  Scenario: The music fades when my stream ends
    Given I am live and music is playing
    When my stream ends
    Then the music fades out over 3 seconds
    And the music is paused

  @core @music/carries-on-after-drop
  Scenario: My stream drops and comes back
    Given my stream dropped while music was playing
    When my stream comes back within 10 minutes
    Then the same track carries on

  @core @music/paused-stays-paused
  Scenario: Music I paused stays paused
    Given I paused the music after my stream dropped
    When my stream comes back
    Then the music stays paused
