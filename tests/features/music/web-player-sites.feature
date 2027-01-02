Feature: Music sites in the web player

  @screen @39/opens-epidemic-sound @39/sites-refused-and-added
  Scenario: The web player for the first time, and a site of my own
    Given I have just installed ShowSteward
    When I open the Web player page
    Then the site "Epidemic Sound" is showing
    When I press "How it works"
    Then the page says "This is Epidemic Sound's own website"
    When I press the key "Escape"
    And I play "Epidemic Sound" in the web player
    And I press "+ Add a site"
    Then the site "Epidemic Sound" isn't in front of "Add a site"
    And I can press "Add site"
    And viewers can hear "Epidemic Sound"
    When I fill in:
      | box     | words                   |
      | Name    | Moonlit Music           |
      | Address | https://moonlit.example |
    And I press "Add site"
    Then I am told "Moonlit Music added"
    And the site "Moonlit Music" is showing

  @screen @music/site-not-showing
  Scenario: A site that can't be shown, until it can
    Given my internet is off
    When I open the Web player page
    Then the page says "Epidemic Sound isn't showing"
    And the page says "This computer is offline. Connect to the internet, then reload."
    When my internet comes back
    And the site "Epidemic Sound" can't be reached
    And I press "Try again"
    Then the page says "Epidemic Sound isn't showing"
    And the page says "The site couldn't be reached. Check your internet connection, then reload."
    When the site "Epidemic Sound" doesn't answer
    And I press "Try again"
    And 30 seconds pass
    Then the page says "Epidemic Sound isn't showing"
    And the page says "The site took too long to answer. Reload to try again."
    When the site "Epidemic Sound" answers again
    And I press "Try again"
    Then the site "Epidemic Sound" is showing

  @core @music/site-address-refused
  Scenario Outline: An address the web player won't take: <what it is>
    Given I have the site "Moonlit Music", with:
      | what    | is                      |
      | address | https://moonlit.example |
    When I add the site "Another", with:
      | what    | is        |
      | address | <address> |
    Then I am told "<reason>"
    And there is no site "Another"

    Examples:
      | what it is               | address                         | reason                                                                                                     |
      | my router                | https://192.168.0.1             | That address is on this computer or your own network. Use a website's own address, starting with https://. |
      | on this computer         | https://localhost               | That address is on this computer or your own network. Use a website's own address, starting with https://. |
      | not secure               | http://moss.example             | ShowSteward only opens secure sites, so the address has to start with https://.                            |
      | no address               | my favourite site               | That isn't a website's address. Copy it from your browser, starting with https://.                         |
      | with a name and password | https://kat:secret@moss.example | That address has a name or password in it. Leave that out and sign in on the site itself.                  |
      | one I have               | https://moonlit.example         | Moonlit Music already has that address.                                                                    |

  @core @music/any-music-service-allowed
  Scenario: Any music service is welcome, until the web player is full
    Given the web player has 18 sites
    When I add the site "Spotify", with:
      | what    | is                       |
      | address | https://open.spotify.com |
    And I add the site "Apple Music", with:
      | what    | is                      |
      | address | https://music.apple.com |
    Then there is a site "Spotify"
    And there is a site "Apple Music"
    When I add the site "Moss Radio", with:
      | what    | is                   |
      | address | https://moss.example |
    Then I am told "The web player holds up to 20 sites. Remove one you don't use first."
    And there is no site "Moss Radio"
    And the web player has 20 sites

  @core @music/site-not-offered-any-more
  Scenario: A site that ShowSteward has to stop offering
    When ShowSteward hears that "Epidemic Sound" is not offered any more, as "Its owner asked us to take it out."
    Then the site "Epidemic Sound" has:
      | what          | is                                 |
      | can be opened | no                                 |
      | why           | Its owner asked us to take it out. |

  @screen @39/follows-page-and-dialogs
  Scenario: I switch the web player on again, and the site keeps to its place in every size of window
    Given "Web player" is off
    When I open the Web player page
    Then the page says "The web player is switched off"
    When I press "Switch it on"
    Then the site "Epidemic Sound" is showing
    When the Studio is as small as it goes
    Then the site fills the page, and covers neither the menu nor the player
    When the Studio is on a portrait monitor
    Then the site fills the page, and covers neither the menu nor the player
    When the Studio is 1920 by 1080
    Then the site fills the page, and covers neither the menu nor the player

  @screen @39/sign-out-of-site
  Scenario: Signing out of a site, and taking it away
    Given I am signed in to the site "Moonlit Music"
    And I am on the Sources page
    When I press "Sign out" on "Moonlit Music"
    Then I am asked "Sign out of Moonlit Music?"
    When I answer "Stay signed in"
    Then I am signed in to the site "Moonlit Music"
    When I press "Sign out" on "Moonlit Music"
    And I answer "Sign out"
    Then I am told "Signed out of Moonlit Music"
    And I am not signed in to the site "Moonlit Music"
    When I sign in to the site "Moonlit Music"
    And I open the Sources page
    And I press "Remove Moonlit Music"
    And I answer "Remove site"
    Then "Moonlit Music" isn't in the list
    When I add the site "Moonlit Music", with:
      | what    | is                      |
      | address | https://moonlit.example |
    Then I am not signed in to the site "Moonlit Music"

  @screen @39/slow-or-stopped-site
  Scenario: Reloading a site that is slow, and one that has stopped
    Given I play "Moonlit Music" in the web player
    And its page is "https://moonlit.example/albums/evening"
    When I press "Open in browser"
    Then "https://moonlit.example/albums/evening" opens in my browser
    When the site "Moonlit Music" answers slowly
    And I press "Reload"
    Then viewers can hear "Moonlit Music" without a break
    And the site "Moonlit Music" is showing
    When the site "Moonlit Music" stops answering
    And I press "Reload"
    And 8 seconds pass
    Then the page says "The site stopped answering. Opening it again…"
    When 5 seconds pass
    And I play "Moonlit Music" in the web player
    Then the site "Moonlit Music" is showing
    And I can hear "Moonlit Music"
