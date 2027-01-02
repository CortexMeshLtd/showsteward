Feature: The relay that brings donations to my PC

  @core @donations/relay-cannot-read
  Scenario: The relay throws away what an alert doesn't need, and nobody there can read the rest
    Given Ko-fi is connected
    And Ko-fi sends these with every payment:
      | words            |
      | kat@example.com  |
      | 1 Harbour Street |
      | 01632 960123     |
    When Kettle_Kat pays £12.00 on Ko-fi for "2 things from my shop"
    Then Kettle_Kat's shop order alert plays
    And the relay has kept none of these:
      | words            |
      | kat@example.com  |
      | 1 Harbour Street |
      | 01632 960123     |
    When I close ShowSteward
    And Rookwood donates £5.00 on Ko-fi with "for the new mic"
    And SubSam donates £3.00 on Ko-fi
    Then the relay holds 2 messages
    And nobody can read these at the relay:
      | words           |
      | Rookwood        |
      | for the new mic |
    When I start ShowSteward
    Then Ko-fi's recent events are:
      | who        | amount |
      | SubSam     | £3.00  |
      | Rookwood   | £5.00  |
      | Kettle_Kat | £12.00 |
    And the relay holds 0 messages

  @core @donations/relay-keeps-72-hours
  Scenario Outline: The relay keeps a donation for 72 hours
    Given Ko-fi is connected
    And I closed ShowSteward
    When Kettle_Kat donates £5.00 on Ko-fi
    And <time> pass
    And I start ShowSteward
    Then Ko-fi has <number> recent events

    Examples:
      | time     | number |
      | 71 hours | 1      |
      | 73 hours | 0      |

  @core @donations/relay-keeps-newest-200
  Scenario: More donations than the relay can keep
    Given Ko-fi is connected
    And I closed ShowSteward
    When Kettle_Kat donates £5.00 on Ko-fi
    And 202 people donate £3.00 on Ko-fi
    And I start ShowSteward
    Then Ko-fi has 200 recent events
    And Kettle_Kat isn't in Ko-fi's recent events
    And I am told "3 were lost before ShowSteward could collect them."

  @screen @75/relay-not-online @80/ready-but-relay-offline
  Scenario Outline: Before the relay is online, there is nothing to sign in to
    Given the relay isn't online yet
    And Patreon can be connected in this version
    And Fourthwall can be connected in this version
    And Throne can be connected in this version
    And Buy Me a Coffee can be connected in this version
    And I am on the Integrations page
    When I press "Read about <service>"
    Then the <service> page opens
    And the page says "Works once ShowSteward's relay is online"
    And I can't press "<button>"

    Examples:
      | service    | button                  |
      | Ko-fi      | Make my link            |
      | Tiltify    | Sign in with Tiltify    |
      | Streamlabs | Sign in with Streamlabs |
      | Patreon    | Sign in with Patreon    |
      | Fourthwall | Sign in with Fourthwall |
      | Throne     | Make my link            |
      | Buy Me a Coffee | Make my link       |

  @screen @donations/relay-not-online-integrations
  Scenario: Integrations before the relay is online, where what needs no relay can be connected
    Given the relay isn't online yet
    And Patreon can be connected in this version
    And Fourthwall can be connected in this version
    And Throne can be connected in this version
    And Buy Me a Coffee can be connected in this version
    And Twitch charity isn't connected
    When I open the Integrations page
    Then these say:
      | what       | says                                      |
      | Ko-fi      | Works once ShowSteward's relay is online. |
      | Tiltify    | Works once ShowSteward's relay is online. |
      | Streamlabs | Works once ShowSteward's relay is online. |
      | Patreon    | Works once ShowSteward's relay is online. |
      | Fourthwall | Works once ShowSteward's relay is online. |
      | Throne     | Works once ShowSteward's relay is online. |
      | Buy Me a Coffee | Works once ShowSteward's relay is online. |
    And I can press:
      | button                 |
      | Read about Ko-fi       |
      | Read about Tiltify     |
      | Read about Streamlabs  |
      | Read about Patreon     |
      | Read about Fourthwall  |
      | Read about Throne      |
      | Read about Buy Me a Coffee |
      | Connect DonorDrive     |
      | Connect Twitch charity |

  @screen @donations/relay-not-online-setup
  Scenario: Setup says the same, and what needs no relay can be connected
    Given the relay isn't online yet
    And Patreon can be connected in this version
    And Fourthwall can be connected in this version
    And Throne can be connected in this version
    And Buy Me a Coffee can be connected in this version
    And Twitch has not let ShowSteward "Twitch charity"
    When I open "Donations" in setup
    Then these say:
      | what       | says                                      |
      | Ko-fi      | Works once ShowSteward's relay is online. |
      | Tiltify    | Works once ShowSteward's relay is online. |
      | Streamlabs | Works once ShowSteward's relay is online. |
      | Patreon    | Works once ShowSteward's relay is online. |
      | Fourthwall | Works once ShowSteward's relay is online. |
      | Throne     | Works once ShowSteward's relay is online. |
      | Buy Me a Coffee | Works once ShowSteward's relay is online. |
    And I can't press "Connect" on any of these:
      | service    |
      | Ko-fi      |
      | Tiltify    |
      | Streamlabs |
      | Throne     |
      | Buy Me a Coffee |
    And I can press "Connect DonorDrive"
    When I turn on "Twitch charity"
    Then I am asked "ShowSteward needs permission to see your charity campaign"

  @screen @75/relay-line-in-about
  Scenario: About says what the relay can and can't see
    Given I have just installed ShowSteward
    When I open the About page
    Then the page says "Ko-fi's donation messages pass through our relay locked, so only your ShowSteward can read them: we can't, and email and postal addresses are removed."
