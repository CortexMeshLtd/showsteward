Feature: What a site in the web player can't do

  @screen @39/cannot-reach-computer
  Scenario Outline: A site can't reach <what>
    Given I have the site "Moonlit Music" open
    When the site "Moonlit Music" asks "<what>" for something
    Then the site "Moonlit Music" gets nothing
    And "<what>" was never asked

    Examples:
      | what                             |
      | a program on this computer       |
      | another device on my own network |
      | ShowSteward                      |
      | a page that isn't secure         |

  @screen @music/site-gets-no-permissions
  Scenario Outline: A site can't watch or listen to me: <what>
    Given I have the site "Moonlit Music" open
    When the site "Moonlit Music" asks for "<what>"
    Then the site "Moonlit Music" gets nothing
    And I am not asked anything

    Examples:
      | what               |
      | my microphone      |
      | my camera          |
      | my screen          |
      | where I am         |
      | notifications      |
      | what I have copied |

  @screen @39/refused-service-link @39/sign-in-and-links
  Scenario: Links on a site, and signing in with a window of its own
    Given the site "Moonlit Music" has these to press:
      | what     | it opens                                    |
      | Router   | http://192.168.0.1                          |
      | About    | https://moonlit.example/about, in a new tab |
      | Download | song.mp3                                    |
      | Sign in  | a small window                              |
    And viewers can hear "Moonlit Music"
    When I press "Router" on "Moonlit Music"
    Then the page says "That page was not opened"
    And I am told "That address is on this computer or your own network."
    And viewers can hear "Moonlit Music"
    When I press "About" on "Moonlit Music"
    Then "https://moonlit.example/about" opens in my browser
    And viewers can hear "Moonlit Music"
    When I press "About" on "Moonlit Music" 4 times, quickly
    Then 3 tabs have opened in my browser
    When I press "Download" on "Moonlit Music"
    Then no file is made
    When I press "Sign in" on "Moonlit Music"
    And I sign in, in the small window that opens
    Then the small window closes
    And I am signed in to the site "Moonlit Music"

  @screen @music/site-opens-nothing-by-itself
  Scenario: A site opens a window or a tab only when I have just pressed something on it
    Given I have the site "Moonlit Music" open
    When the site "Moonlit Music" tries to open 5 tabs and a window
    Then nothing has opened
    When I press "Play" on "Moonlit Music"
    And 1.6 seconds pass
    And the site "Moonlit Music" tries to open 5 tabs and a window
    Then nothing has opened
    When I press "Play" on "Moonlit Music"
    And I go to another page
    And the site "Moonlit Music" tries to open 5 tabs and a window
    Then nothing has opened
    When I open the Web player page
    And I press "Play" on "Moonlit Music"
    And the site "Moonlit Music" tries to open 5 tabs and a window
    Then 1 tab has opened in my browser

  @by-hand @music/real-site-sign-in @to-build
  Scenario: Signing in to a real site
    Given a real music site that signs people in with a small window
    When I sign in to it in the web player
    Then the window closes and the site is signed in
