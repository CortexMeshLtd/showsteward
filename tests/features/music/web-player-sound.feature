Feature: Where the web player's sound goes

  @screen @39/sound-in-both-places @39/plays-on-when-closed
  Scenario: A site plays for viewers and for me, wherever I look
    Given viewers can hear "Moonlit Music"
    When I open the Web player page
    Then the site "Moonlit Music" is showing
    And I can hear "Moonlit Music"
    When I go to another page
    Then viewers can hear "Moonlit Music" without a break
    When I close the Studio
    Then viewers can hear "Moonlit Music" without a break
    And I can hear "Moonlit Music" without a break
    When I open the Web player page
    Then the site "Moonlit Music" is showing
    And viewers can hear "Moonlit Music" without a break

  @core @39/sign-in-kept
  Scenario: A site still knows me after a restart
    Given I am signed in to the site "Moonlit Music"
    When ShowSteward restarts
    Then I am signed in to the site "Moonlit Music"

  @core @39/do-not-stream-site @39/send-music-off
  Scenario: A site only I hear
    Given viewers can hear "Moonlit Music"
    When I turn off "Send music to stream"
    Then viewers can't hear "Moonlit Music"
    And I can hear "Moonlit Music"
    When I turn on "Send music to stream"
    Then viewers can hear "Moonlit Music"
    When I label "Moonlit Music" "Do not stream"
    Then viewers can't hear "Moonlit Music"
    And I can hear "Moonlit Music"
    When I press "Pause"
    And I play "Moonlit Music" in the web player
    Then viewers can't hear "Moonlit Music"
    And I can hear "Moonlit Music"

  @core @39/dips-under-alert
  Scenario: A site makes room for an alert, and comes back when OBS does
    Given my settings are:
      | setting                   | is  |
      | Lower music during alerts | on  |
      | Lower it by               | 30% |
      | Stream                    | 50  |
    And the follow alert has:
      | what  | is    |
      | Sound | Chime |
    And viewers can hear "Moonlit Music" at 50
    When Kettle_Kat follows me
    Then viewers can hear "Moonlit Music" at 35
    When Kettle_Kat's follow alert finishes
    Then viewers can hear "Moonlit Music" at 50
    When OBS closes
    And OBS opens
    Then viewers can hear "Moonlit Music" at 50

  @screen @music/site-says-who-hears-it
  Scenario: The Web player page says who hears the site
    Given viewers can hear "Moonlit Music"
    When I open the Web player page
    Then the page says "Sound is going to your stream"
    When I open the Audio routing page
    And I turn off "Send music to stream"
    And I open the Web player page
    Then the page says:
      | words                                       |
      | Only you can hear this                      |
      | "Send music to stream" is off               |
      | You hear this in Listen, and viewers don't. |
    When I open the Audio routing page
    And I turn on "Send music to stream"
    And I open the Web player page
    And OBS closes
    Then the page says:
      | words                                                             |
      | Not reaching your stream                                          |
      | Viewers can't hear Moonlit Music                                  |
      | "ShowSteward Music" isn't running in OBS, or isn't connected yet. |
    When I label "Moonlit Music" "Do not stream"
    Then the page says "Only you can hear this"
    When I press "Pause"
    Then the page says "Nothing is playing"

  @by-hand @39/real-epidemic-sound @to-build
  Scenario: The real Epidemic Sound
    Given I am signed in to the real Epidemic Sound in the web player
    When I listen to it for ten minutes
    Then it sounds as it does in a browser, in stereo and with no gaps
